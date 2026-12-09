import { z } from "zod";
import { auth } from "@/server/auth";
import { getAuthRuntimeConfig } from "@/server/auth/config";
import { readBoundedJson } from "@/server/http/read-bounded-json";
import { applicationGoal } from "@/server/assistant/runs/application-graph";
import { ApplicationRunAlreadyPresent, ApplicationRunNotFound } from "@/server/assistant/runs/application-run-service";
import { applicationRunsAvailable, applicationRunRuntime } from "@/server/assistant/runs/runtime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), runId: z.uuid(), goal: applicationGoal }).strict(),
  z.object({ action: z.literal("advance"), runId: z.uuid(), location: z.string().trim().max(80).regex(/^[^\p{Cc}\p{Cf}]*$/u).optional() }).strict(),
  z.object({ action: z.literal("remove"), runId: z.uuid() }).strict(),
]);

async function identity(request: Request) {
  return (await auth.api.getSession({ headers: request.headers }))?.user.id ?? null;
}

export async function GET(request: Request) {
  try {
    const owner = await identity(request);
    if (!owner) return json({ error: "Sign in to open application tasks." }, 401);
    if (!(await applicationRunsAvailable())) return json({ error: "Application tasks are unavailable here." }, 404);
    return json({ task: await applicationRunRuntime().latest(owner) });
  } catch {
    return json({ error: "Could not recover the saved task. Try again." }, 503);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await identity(request);
    if (!owner) return json({ error: "Sign in to use application tasks." }, 401);
    const origin = request.headers.get("origin");
    if (!origin || !getAuthRuntimeConfig().trustedOrigins.includes(origin)) return json({ error: "Untrusted origin." }, 403);
    if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
      return json({ error: "Expected JSON." }, 415);
    }
    if (!(await applicationRunsAvailable())) return json({ error: "Application tasks are unavailable here." }, 404);
    const body = await readBoundedJson(request, 2048);
    if (body === "too-large") return json({ error: "Task request is too large." }, 413);
    if (body === "invalid") return json({ error: "Invalid JSON." }, 400);
    const parsed = action.safeParse(body.value);
    if (!parsed.success) return json({ error: "Check the role or location and try again." }, 400);
    const v = parsed.data;
    const service = applicationRunRuntime();
    if (v.action === "start") return json({ task: await service.start(owner, v.runId, v.goal) });
    if (v.action === "advance") return json({ task: await service.advance(owner, v.runId, v.location) });
    if (!(await service.remove(owner, v.runId))) return json({ error: "Task not found." }, 404);
    return json({ task: null });
  } catch (error) {
    if (error instanceof ApplicationRunAlreadyPresent) return json({ error: "Your account already has an application task." }, 409);
    if (error instanceof ApplicationRunNotFound) return json({ error: "Task not found." }, 404);
    return json({ error: "Could not finish that step. Recover the task before retrying." }, 503);
  }
}
