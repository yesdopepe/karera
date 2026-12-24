import { z } from "zod";

import type { Database } from "../db/client";
import { claimUsage } from "../llm/usage";
import type { FoundContact } from "./official-contacts";
import { businessAddress } from "./official-contacts";
import { onCompanyHost } from "./site";
import { cutText } from "./text";

const api = "https://api.hunter.io/v2/";
export type HunterProblem = "not_configured" | "limit_reached" | "provider_limit" | "unavailable" | "still_checking" | "opted_out";
export class HunterError extends Error {
  constructor(readonly code: HunterProblem) {
    super("Contact finder failed: " + code);
    this.name = "HunterError";
  }
}

const text = z.string().nullish().transform((value) => cutText(value?.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim() ?? "", 160) || null);
const searchResult = z.object({
  data: z.object({
    disposable: z.boolean().nullish(), webmail: z.boolean().nullish(),
    emails: z.array(z.object({
      value: z.string(), type: z.string().nullish(), confidence: z.number().min(0).max(100).nullish(),
      first_name: text, last_name: text, position: text,
      sources: z.array(z.object({ uri: z.string().nullish(), still_on_page: z.boolean().nullish() })).nullish(),
    })).max(100),
  }),
});
const verifierResult = z.object({
  data: z.object({
    status: z.enum(["valid", "invalid", "accept_all", "webmail", "disposable", "unknown"]),
    score: z.number().min(0).max(100).nullish(),
  }),
});
export type HunterVerification = { result: z.infer<typeof verifierResult>["data"]["status"]; confidence: number | null };

/** Only a "valid" answer proves the mailbox. Everything uncertain stays risky. */
export function verificationStatus(result: HunterVerification["result"]): "verified" | "risky" | "invalid" {
  if (result === "valid") return "verified";
  return result === "invalid" || result === "disposable" ? "invalid" : "risky";
}

function publicSource(uri: string | null | undefined): string | null {
  if (!uri || uri.length > 2_000) return null;
  try {
    const url = new URL(uri);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch { return null; }
}

export type Hunter = {
  search(host: string): Promise<FoundContact[]>;
  verify(email: string): Promise<HunterVerification>;
};

/** No retry anywhere: every request may use a paid credit. */
export function createHunter(options: {
  env?: Record<string, string | undefined>;
  claim: (kind: "search" | "verify") => Promise<boolean>;
  send?: typeof fetch;
}): Hunter {
  const key = (options.env ?? process.env).KARERA_HUNTER_API_KEY?.trim();
  const send = options.send ?? fetch;

  async function call<T extends z.ZodType>(kind: "search" | "verify", path: string, params: Record<string, string>, schema: T): Promise<z.output<T>> {
    if (!key) throw new HunterError("not_configured");
    if (!await options.claim(kind)) throw new HunterError("limit_reached");
    let response: Response;
    let body: unknown;
    try {
      response = await send(api + path + "?" + new URLSearchParams(params).toString(), {
        redirect: "error", cache: "no-store", headers: { Accept: "application/json", "X-API-KEY": key },
        signal: AbortSignal.timeout(kind === "verify" ? 25_000 : 12_000),
      });
      body = response.status === 200 ? await response.json() : await response.body?.cancel();
    } catch { throw new HunterError("unavailable"); }
    if (response.status === 202) throw new HunterError("still_checking");
    if (response.status === 451) throw new HunterError("opted_out");
    if (response.status === 403 || response.status === 429) throw new HunterError("provider_limit");
    const parsed = schema.safeParse(body);
    if (response.status !== 200 || !parsed.success) throw new HunterError("unavailable");
    return parsed.data;
  }

  return {
    async search(host) {
      const { data } = await call("search", "domain-search", {
        domain: host, type: "personal", required_field: "full_name,position", limit: "10",
      }, searchResult);
      if (data.disposable || data.webmail) return [];
      const allowed = onCompanyHost(host);
      const found = new Map<string, FoundContact>();
      for (const row of data.emails) {
        const email = businessAddress(row.value);
        const name = [row.first_name, row.last_name].filter(Boolean).join(" ");
        const sourceUrl = row.sources?.filter((source) => source.still_on_page !== false)
          .map(({ uri }) => publicSource(uri)).find(Boolean) ?? null;
        // Without a public source there is no way to say where this came from.
        if (!email || !allowed(email.split("@")[1]!) || !name || !sourceUrl || found.has(email)) continue;
        found.set(email, {
          name, title: row.position, email, source: "hunter", sourceUrl,
          confidence: row.confidence == null ? null : row.confidence / 100,
        });
      }
      return [...found.values()].slice(0, 10);
    },
    async verify(email) {
      const { data } = await call("verify", "email-verifier", { email }, verifierResult);
      return { result: data.status, confidence: data.score == null ? null : data.score / 100 };
    },
  };
}

const day = 86_400;
const limits = { search: { person: 5, everyone: 25 }, verify: { person: 10, everyone: 50 } } as const;
const exhausted = new Error("Contact finder limit reached");

/** A daily budget per person, and one for the whole app so one key cannot be drained. */
export async function claimHunter(db: Database, userId: string, kind: "search" | "verify"): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      const claim = (owner: string, scope: "person" | "everyone") =>
        claimUsage(tx, owner, { purpose: `hunter_${kind}_${scope}`, limit: limits[kind][scope], windowSeconds: day });
      // Rolling back returns the person's own use when the shared budget is empty.
      if (!await claim(userId, "person") || !await claim("everyone", "everyone")) throw exhausted;
    });
    return true;
  } catch (error) {
    if (error === exhausted) return false;
    throw error;
  }
}

export const hunterFor = (db: Database, userId: string) => createHunter({ claim: (kind) => claimHunter(db, userId, kind) });
export const hunterConfigured = (env: Record<string, string | undefined> = process.env) => Boolean(env.KARERA_HUNTER_API_KEY?.trim());
