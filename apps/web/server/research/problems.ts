import type { TRPC_ERROR_CODE_KEY } from "@trpc/server";

import type { LlmErrorCode } from "../llm/client";
import type { DraftError } from "./draft";
import type { DraftProblem } from "./drafts";
import type { HunterProblem } from "./hunter";
import type { StartResult } from "./research";

type StartProblem = Extract<StartResult, { ok: false }>["problem"];
type Explained = readonly [code: TRPC_ERROR_CODE_KEY, message: string];

/** What the person reads when a step cannot be done. One place, so the wording stays the same. */
export const startProblems: Record<StartProblem, Explained> = {
  invalid: ["BAD_REQUEST", "Enter a company website, such as example.com."],
  shared: ["BAD_REQUEST", "This is a shared site, not the company's own. Enter the company's own website."],
  job_board: ["BAD_REQUEST", "This is a job board. Enter the company's own website."],
  job_not_found: ["NOT_FOUND", "This job is no longer available. Choose another one."],
  limit_reached: ["TOO_MANY_REQUESTS", "You can research 15 companies a day. Try again tomorrow."],
};

export const draftProblems: Record<DraftProblem, Explained> = {
  not_found: ["NOT_FOUND", "This draft or contact no longer exists. Reload the page."],
  not_ready: ["PRECONDITION_FAILED", "Wait until the company's pages have been read."],
  contact_unusable: ["PRECONDITION_FAILED", "This address cannot be used. Choose another contact."],
  changed: ["CONFLICT", "This email was changed meanwhile, in another tab or by Karera in the chat. Copy your text first, then undo your changes or reload the page to see the latest version."],
  already_saved: ["CONFLICT", "This draft is already in a campaign. Edit it there."],
  no_subject: ["BAD_REQUEST", "Nothing was saved. The subject or the text had no sentence that your sources support."],
  facts_changed: ["PRECONDITION_FAILED", "Some facts behind this draft have changed. Save the draft again to check it."],
  campaign_not_found: ["PRECONDITION_FAILED", "This campaign is no longer a draft. Choose another one."],
  already_in_campaign: ["CONFLICT", "This campaign already has an email to this address."],
  campaign_full: ["PRECONDITION_FAILED", "This campaign has the maximum number of people. Choose another one."],
};

export const draftErrors: Record<DraftError["code"], Explained> = {
  nothing_supported: ["UNPROCESSABLE_CONTENT", "The draft had no company fact that its sources support, so it was not saved. Try again."],
  no_evidence: ["PRECONDITION_FAILED", "There are no company facts to write from. Research the company again first."],
};

export const modelProblems: Record<LlmErrorCode, Explained> = {
  not_configured: ["PRECONDITION_FAILED", "Writing is not set up on this server yet."],
  limit_reached: ["TOO_MANY_REQUESTS", "You have reached today's writing limit. Try again tomorrow."],
  unavailable: ["SERVICE_UNAVAILABLE", "The writing service did not answer. Nothing was changed. Try again."],
  invalid_output: ["SERVICE_UNAVAILABLE", "The writing service gave an unusable answer. Nothing was changed. Try again."],
};

export const hunterProblems: Record<HunterProblem, Explained> = {
  not_configured: ["PRECONDITION_FAILED", "Contact search is not set up on this server yet."],
  limit_reached: ["TOO_MANY_REQUESTS", "You have reached today's limit for contact search or address checks. Try again tomorrow."],
  provider_limit: ["TOO_MANY_REQUESTS", "Hunter is not accepting more requests right now. Try again later."],
  unavailable: ["SERVICE_UNAVAILABLE", "Hunter did not answer. Try again later."],
  still_checking: ["SERVICE_UNAVAILABLE", "Hunter is still checking this address. Try again in a minute."],
  opted_out: ["PRECONDITION_FAILED", "Hunter may not share details for this company or person."],
};
