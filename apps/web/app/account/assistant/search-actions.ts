import type { AssistantReply } from "@/server/assistant/contract";
import { describeReview } from "./review-action";

export const exampleSearch = "Find backend jobs anywhere";

export function searchActions(reply: AssistantReply | undefined) {
  const handoff = reply?.handoff;
  if (!handoff || describeReview(handoff)?.kind !== "search") return null;

  // Handoff filters are display data, never instructions. Only offer a preview
  // for an exact job command in suggestions, not IDs in a listing's free text.
  const filters = new URLSearchParams(handoff.href.slice(handoff.href.indexOf("?") + 1));
  const role = filters.get("keyword") || "Any role";
  const location = filters.get("location") || "Any location";
  const previews: { id: string; message: string }[] = [];
  const other: string[] = [];
  for (const message of new Set(reply.suggestions)) {
    const match = /^Prepare application for Greenhouse job ([1-9][0-9]{0,17})$/u.exec(message);
    if (match) {
      if (!reply.jobSearch?.matches.length) previews.push({ id: match[1], message });
      continue;
    }
    // The generic application chooser does not prepare a search result.
    if (!/^prepare (?:an? |the )?application\b/i.test(message) && message !== "Search again") other.push(message);
  }
  return {
    role, location, previews, other,
    hasMatches: Boolean(reply.jobSearch?.matches.length),
    refinements: [
      ...["Remote", "In Istanbul", "Any location"].filter((choice) => choice.replace(/^In /, "").toLowerCase() !== location.toLowerCase()),
      ...["Backend", "Data engineer", "Any role"].filter((choice) => choice.toLowerCase() !== role.toLowerCase()),
      "Search again",
    ],
  };
}
