/** Only explicit review-queue requests belong to this local action, not job-specific review prompts. */
export function isPendingReviewsRequest(message: string): boolean {
  const action = message.trim().toLowerCase().replace(/[.!?]+$/, "").replace(/\s+/g, " ");
  return /^(?:pending reviews|(?:show|open|list)(?: me)? (?:my )?pending reviews|what needs my review|what'?s pending review|what do i need to review)$/.test(action);
}
