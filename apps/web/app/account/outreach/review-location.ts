import { z } from "zod";

const draftId = z.uuid();

export function reviewDraftId(value: unknown): string | null {
  return typeof value === "string" && draftId.safeParse(value).success ? value : null;
}

export function outreachReviewHref(embedded: boolean, candidate?: string) {
  const id = reviewDraftId(candidate);
  if (!embedded) return id ? `/account/outreach?draft=${encodeURIComponent(id)}#draft-heading` : "/account/outreach";
  return id
    ? `/account/assistant?review=outreach&draft=${encodeURIComponent(id)}#draft-heading`
    : "/account/assistant?review=outreach#career-review";
}

export function outreachResearchHref(inline: boolean, candidate?: string) {
  if (!inline) return "#official-research";
  const id = reviewDraftId(candidate);
  return id ? `/account/assistant?review=outreach&draft=${encodeURIComponent(id)}&research=1#official-research` : null;
}

export const pendingReviewsChanged = "karera:pending-reviews-changed";
