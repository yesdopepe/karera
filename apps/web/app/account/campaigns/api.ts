import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";

import type { AppRouter } from "@/server/trpc/routers/_app";

// Dates arrive as strings, which is what these inferred types say.
type Inputs = inferRouterInputs<AppRouter>;
type Outputs = inferRouterOutputs<AppRouter>;

export type Campaign = Outputs["campaign"]["get"];
export type CampaignSummary = Outputs["campaign"]["list"][number];
export type Person = Campaign["people"][number];
export type Email = Person["emails"][number];
export type Gmail = Outputs["mail"]["status"];

type Calls = {
  "campaign.list": [undefined, Outputs["campaign"]["list"]];
  "campaign.get": [Inputs["campaign"]["get"], Campaign];
  "campaign.updateSettings": [Inputs["campaign"]["updateSettings"], Campaign];
  "campaign.updateEmail": [Inputs["campaign"]["updateEmail"], Campaign];
  "campaign.removeEmail": [Inputs["campaign"]["removeEmail"], Campaign];
  "campaign.combine": [Inputs["campaign"]["combine"], Outputs["campaign"]["combine"]];
  "campaign.deleteDraft": [Inputs["campaign"]["deleteDraft"], Outputs["campaign"]["deleteDraft"]];
  "campaign.approve": [Inputs["campaign"]["approve"], Campaign];
  "campaign.pause": [Inputs["campaign"]["pause"], Campaign];
  "campaign.resume": [Inputs["campaign"]["resume"], Campaign];
  "campaign.cancel": [Inputs["campaign"]["cancel"], Campaign];
  "campaign.resolveUnknown": [Inputs["campaign"]["resolveUnknown"], Campaign];
  "campaign.blockRecipient": [Inputs["campaign"]["blockRecipient"], Campaign];
  "mail.status": [undefined, Gmail];
  "mail.disconnect": [undefined, Outputs["mail"]["disconnect"]];
};
type Query = "campaign.list" | "campaign.get" | "mail.status";
export type Mutation = Exclude<keyof Calls, Query>;

/** The message is written for the person and safe to show. */
export class RequestError extends Error {}

async function read<T>(request: Promise<Response>): Promise<T> {
  let response: Response;
  let body: { result?: { data: T }; error?: { message?: string } } | null;
  try {
    response = await request;
    body = await response.json() as typeof body;
  } catch {
    throw new RequestError("Karera could not be reached. Check your connection and look at the campaign again before you repeat this.");
  }
  if (response.ok && body?.result) return body.result.data;
  if (response.status === 401) throw new RequestError("Your session ended. Sign in again to continue.");
  // Input errors arrive as a JSON list, which is not something to show.
  const message = body?.error?.message;
  if (message && response.status < 500 && !message.trimStart().startsWith("[")) throw new RequestError(message);
  throw new RequestError(response.status < 500 ? "Check the values you entered." : "Something went wrong on our side. Reload the page to see what was saved.");
}

export function query<K extends Query>(name: K, input: Calls[K][0], signal?: AbortSignal) {
  const search = input === undefined ? "" : "?input=" + encodeURIComponent(JSON.stringify(input));
  return read<Calls[K][1]>(fetch(`/api/trpc/${name}${search}`, { cache: "no-store", credentials: "same-origin", signal }));
}

export function mutate<K extends Mutation>(name: K, input: Calls[K][0]) {
  return read<Calls[K][1]>(fetch(`/api/trpc/${name}`, {
    method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
    body: input === undefined ? undefined : JSON.stringify(input),
  }));
}

export const messageOf = (error: unknown) => error instanceof RequestError ? error.message : "Something went wrong. Reload the page to see what was saved.";
