import type { Answer } from "./answers";

export type ApplicantPromptControl = {
  kind: "short-text" | "yes-no";
  // Provider-local fingerprint material, never an answer or a profile fact.
  sourceKey: string;
};

export type ApplicantPrompt = { id: string; label: string; kind: ApplicantPromptControl["kind"] };

export const applicantPromptMaxLength = 160;
export const languagePromptLabel = "What is your primary programming language and/or framework?";
export const sponsorshipPromptLabel = "Will you now or in the future require sponsorship for a visa to remain in your current location?";

export function selectApplicantPrompts(answers: readonly Answer[]): ApplicantPrompt[] {
  const sourceCounts = new Map<string, number>();
  const labelCounts = new Map<string, number>();
  for (const answer of answers) {
    labelCounts.set(answer.label, (labelCounts.get(answer.label) ?? 0) + 1);
    if (!answer.applicantPrompt) continue;
    const key = answer.applicantPrompt.sourceKey;
    sourceCounts.set(key, (sourceCounts.get(key) ?? 0) + 1);
  }
  return answers.flatMap(answer => {
    const prompt = answer.applicantPrompt;
    if (!prompt || answer.state !== "manual" || !answer.required || answer.requirementUnverified ||
        sourceCounts.get(prompt.sourceKey) !== 1 || labelCounts.get(answer.label) !== 1) return [];
    return [{ id: answer.id, label: answer.label, kind: prompt.kind }];
  });
}

export function confirmApplicantAnswer(kind: ApplicantPrompt["kind"], input: string): string | null {
  const text = input.trim();
  if (kind === "yes-no") return input === "Yes" || input === "No" ? input : null;
  return text.length > 0 && text.length <= applicantPromptMaxLength &&
    !/[\p{Cc}\p{Cf}]/u.test(text) && /[\p{L}\p{N}]/u.test(text) ? text : null;
}
