import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import * as schema from "../db/schema";
import { exportFixturePilotObservation } from "../../../../evaluation/outreach/app-observation";
import { prepareSourceBackedResearch } from "./research-store";

const enabled = process.env.KARERA_DISPOSABLE_TEST_DB === "1" || process.env.GITHUB_ACTIONS === "true";

describe.skipIf(!enabled)("research evidence persistence", () => {
  it("atomically reuses exact chunk IDs and stores a browse-only candidate", async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      !["/karera", "/karera_test"].includes(url.pathname)) throw new Error("Use a disposable loopback PostgreSQL database");
    const pool = new Pool({ connectionString: url.href, max: 2, connectionTimeoutMillis: 3500 });
    const database = drizzle({ client: pool, schema });
    const input = { claim: "documented-api", tone: "concise" } as const;
    const get = vi.fn(async (source: unknown) => new Response(source === "https://ikas.com/tr/hakkimizda"
      ? '<footer><a href="https://ikas.hrpanda.co/tr">Kariyer</a></footer>'
      : "<article><p>ikas provides API's to make it possible for customers to create their custom integrations with Private Apps.</p><code>curl --request POST 'https://api.myikas.com/api/v1/admin/graphql'</code></article>",
    { headers: { "content-type": "text/html" } }));
    try {
      const [a, b] = await Promise.all([
        prepareSourceBackedResearch(database, input, get as typeof fetch),
        prepareSourceBackedResearch(database, input, get as typeof fetch),
      ]);
      expect(a).toEqual(b);
      if (a.state !== "available" || !a.channel) throw new Error("Missing prepared evidence.");
      expect(a).toMatchObject({ state: "available", canSend: false, channel: { canSend: false, email: null } });
      expect(Object.hasOwn(a.draft, "recipient")).toBe(false);
      expect(a.draft.claims[0].evidenceIds).toEqual(a.evidence.chunks.map(({ id }) => id));
      const stored = await pool.query("select metadata from source_snapshots where id=$1", [a.channel.snapshotId]);
      expect(stored.rows[0].metadata).toMatchObject({
        responseSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
        contactCandidate: { verification: "linked-from-official-site", confidence: "high", canSend: false },
      });
      const exported = exportFixturePilotObservation(input, a);
      expect(exported).toEqual({
        schema: "karera-q2-app-capture/v1", acquisition: "synthetic-transport", cohort: "ikas-pilot-only",
        channelEvidence: "legacy-incomplete",
        run: {
          observation: {
            id: "ikas-platform-engineering", status: "draft",
            claims: [{ text: a.draft.claims[0].text, evidenceIds: a.evidence.chunks.map(({ id }) => id) }],
          },
          captures: [{
            snapshotId: a.evidence.snapshotId, url: a.evidence.url, hash: a.evidence.hash, chunks: a.evidence.chunks,
          }],
          channels: [],
        },
      });
      expect(exportFixturePilotObservation(input, {
        ...a,
        draft: { ...a.draft, subject: "fixture private title", body: "fixture private body" },
      })).toEqual(exported);
      expect(exportFixturePilotObservation(input, {
        ...a, evidence: { ...a.evidence, chunks: a.evidence.chunks.map((chunk, ordinal) =>
          ordinal === 0 ? { ...chunk, id: a.evidence.snapshotId } : chunk) },
      })).toMatchObject({ reason: "ambiguous-evidence-ids", run: { captures: [], observation: { status: "unavailable" } } });
      expect(exportFixturePilotObservation(input, {
        ...a, draft: { ...a.draft, claims: a.draft.claims.map((claim) => ({ ...claim, text: "fixture private claim" })) },
      })).toMatchObject({ reason: "unreviewed-claim", run: { captures: [], observation: { status: "unavailable" } } });
      const untouched = get.mock.calls.length;
      const unsupportedInput = { ...input, claim: "hiring-claim" } as const;
      const unsupported = await prepareSourceBackedResearch(database, unsupportedInput, get as typeof fetch);
      expect(unsupported).toEqual({ state: "unsupported" });
      expect(exportFixturePilotObservation(unsupportedInput, unsupported)).toMatchObject({
          reason: "unsupported-without-reviewed-capture",
          run: { observation: { status: "unavailable" }, captures: [], channels: [] },
        });
      expect(get).toHaveBeenCalledTimes(untouched);
    } finally {
      await pool.end();
    }
  });
});
