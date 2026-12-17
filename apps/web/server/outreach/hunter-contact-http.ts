import { z } from "zod";
import { readBoundedJson } from "../http/read-bounded-json";
import { createHunterContactDiscovery } from "./hunter-contact-discovery";
import { reviewedSourcePlan } from "./reviewed-sources";

const inputSchema = z.object({
  intent: z.literal("find-public-work-contacts"),
  companyId: z.string().min(1).max(64),
  confirmDomain: z.string().min(1).max(253),
}).strict();

type Dependencies = {
  getUserId(request: Request): Promise<string | null>;
  trustedOrigins(): readonly string[];
  /** The claim uses the session owner and does not receive supplier data. */
  claimLookup(ownerId: string): Promise<boolean>;
  config(): { apiKey: string | undefined; allowedDomains: string | undefined };
  request?: typeof fetch;
};

export function reviewedContactTarget(id: unknown) {
  const plan = reviewedSourcePlan(id);
  // Only an existing, source-reviewed company can select a target. Keep the
  // registrable domain explicit: never guess it from user-supplied URLs or names.
  if (plan?.id !== "docker-container-tooling" || plan.companyUrl !== "https://www.docker.com/company/") return null;
  return { companyId: plan.id, domain: "docker.com" } as const;
}

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export function createHunterContactHandler(deps: Dependencies) {
  return async function POST(request: Request): Promise<Response> {
    try {
      if (request.method !== "POST") return reply({ state: "invalid-request" }, 405);
      const origin = request.headers.get("Origin");
      const fetchSite = request.headers.get("Sec-Fetch-Site");
      // A lookup can spend credits. Do not permit untrusted, cross-origin or
      // missing-Origin requests, even with an existing sign-in cookie.
      if (!origin || origin !== new URL(request.url).origin || !deps.trustedOrigins().includes(origin) ||
          (fetchSite !== null && fetchSite !== "same-origin")) return reply({ state: "invalid-origin" }, 403);
      const ownerId = await deps.getUserId(request);
      if (!ownerId) return reply({ state: "sign-in-required" }, 401);
      if (request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return reply({ state: "invalid-content-type" }, 415);
      const body = await readBoundedJson(request, 512);
      if (body === "too-large") return reply({ state: "request-too-large" }, 413);
      const input = body !== "invalid" ? inputSchema.safeParse(body.value) : null;
      if (!input?.success) return reply({ state: "invalid-request" }, 400);
      const target = reviewedContactTarget(input.data.companyId);
      if (!target) return reply({ state: "unsupported-company" }, 404);
      // The explicit same-origin POST confirms the shown domain once. No plan,
      // draft, LLM, guessed email, or lookup URL executes this paid action.
      if (input.data.confirmDomain !== target.domain) return reply({ state: "confirmation-required", target }, 409);

      const budget: { result?: "limited" | "failed" } = {};
      const discovery = createHunterContactDiscovery({
        ...deps.config(),
        request: deps.request,
        async authorizeDomain(domain, signal) {
          if (domain !== target.domain || signal.aborted || request.signal.aborted) return false;
          try {
            if (!await deps.claimLookup(ownerId)) { budget.result = "limited"; return false; }
            return !signal.aborted && !request.signal.aborted;
          } catch {
            budget.result = "failed";
            return false;
          }
        },
      });
      const result = await discovery.search(target.domain);
      if (result.state === "available") return reply({ ...result, target });
      if (result.state === "disabled") return reply({ state: "disabled" }, 503);
      if (result.state === "blocked") {
        if (budget.result === "limited") return reply({ state: "daily-limit" }, 429);
        if (budget.result === "failed") return reply({ state: "unavailable" }, 503);
        return reply({ state: "not-admitted" }, 403);
      }
      // Credentials, provider response text, reasons, and candidate values
      // never get sent in an error response or logged here.
      if (result.reason === "provider-limited") return reply({ state: "provider-limited" }, 429);
      return reply({ state: "unavailable" }, 503);
    } catch {
      return reply({ state: "unavailable" }, 503);
    }
  };
}
