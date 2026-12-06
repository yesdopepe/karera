import { outreachDraftSchema } from "@karera/contracts";
import { z } from "zod";

export const pilotAction = "outreach.pilot-dry-run";
export const pilotSource = {
  id: "c2dfa121-9c42-4203-a709-1c744c8597be",
  url: "https://ikas.dev/docs/api/getting-started/authentication",
  label: "ikas developer documentation",
  summary: "The developer documentation describes the Admin GraphQL API and authentication for private integrations. It does not describe a job opening.",
} as const;

export const themeSource = {
  id: "ffbaadd4-35f7-43a9-b5c4-707f2ff5845d",
  url: "https://ikas.dev/docs/theme/getting-started/introduction",
  label: "ikas theme toolkit introduction",
  summary: "The developer portal describes how to build storefront themes and says this version of its documentation is for early access and beta testers only. It does not describe a job opening or confirm wider availability.",
} as const;

export const topicSchema = z.enum(["documented-api", "documented-theme"]);
export type OutreachTopic = z.infer<typeof topicSchema>;

export function topicForSource(id: string): OutreachTopic {
  return id === themeSource.id ? "documented-theme" : "documented-api";
}

export const toneSchema = z.enum(["concise", "warm"]);
export const claimSchema = z.enum(["documented-api", "documented-theme", "hiring-claim"]);
export const pilotInput = z.object({ tone: toneSchema, claim: claimSchema }).strict();
export type PilotInput = z.infer<typeof pilotInput>;

export function makePilotReview(input: PilotInput) {
  const selected = input.claim === "documented-api"
    ? { evidence: pilotSource, fact: "ikas documents a GraphQL Admin API for private integrations." }
    : input.claim === "documented-theme"
      ? { evidence: themeSource, fact: "ikas publishes early-access documentation for building storefront themes." }
      : null;
  // No arbitrary claim, URL or evidence ID can be accepted from the browser.
  if (!selected) return null;
  const { evidence, fact } = selected;
  const opening = input.tone === "warm" ? "Hi ikas team, I enjoyed reading your developer documentation." : "Hello ikas team,";
  return {
    draft: outreachDraftSchema.parse({
      recipient: "outreach-pilot@example.com",
      subject: input.tone === "warm" ? "A quick introduction from the Karera pilot" : "Interest in engineering at ikas",
      body: [opening, fact, "I’m interested in engineering work in this area and would welcome a pointer to your official careers page.", "Thanks,\nKarera test candidate"].join("\n\n"),
      claims: [{ text: fact, kind: "company", evidenceIds: [evidence.id] }],
    }),
    input,
    evidence,
  };
}
