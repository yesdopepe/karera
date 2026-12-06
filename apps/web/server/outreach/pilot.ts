import { outreachDraftSchema } from "@karera/contracts";
import { z } from "zod";

export const pilotAction = "outreach.pilot-dry-run";
export const pilotSource = {
  id: "c2dfa121-9c42-4203-a709-1c744c8597be",
  url: "https://ikas.dev/docs/api/getting-started/authentication",
  label: "ikas developer documentation",
  summary: "The developer documentation describes the Admin GraphQL API and authentication for private integrations. It does not describe a job opening.",
} as const;

export const toneSchema = z.enum(["concise", "warm"]);
export const claimSchema = z.enum(["documented-api", "hiring-claim"]);
export const pilotInput = z.object({ tone: toneSchema, claim: claimSchema }).strict();
export type PilotInput = z.infer<typeof pilotInput>;

export function makePilotReview(input: PilotInput) {
  if (input.claim !== "documented-api") return null;
  const fact = "ikas documents a GraphQL Admin API for private integrations.";
  const opening = input.tone === "warm" ? "Hi ikas team, I enjoyed reading your developer documentation." : "Hello ikas team,";
  return {
    draft: outreachDraftSchema.parse({
      recipient: "outreach-pilot@example.com",
      subject: input.tone === "warm" ? "A quick introduction from the Karera pilot" : "Interest in engineering at ikas",
      body: [opening, fact, "I’m interested in engineering work in this area and would welcome a pointer to your official careers page.", "Thanks,\nKarera test candidate"].join("\n\n"),
      claims: [{ text: fact, kind: "company", evidenceIds: [pilotSource.id] }],
    }),
    input,
    evidence: pilotSource,
  };
}
