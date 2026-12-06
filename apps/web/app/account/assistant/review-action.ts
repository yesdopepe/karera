import type { AssistantHandoff } from "@/server/assistant/contract";

export type ReviewAction = {
  kind: "search" | "application" | "outreach" | "campaign" | "profile";
  title: string;
  note: string;
};

export function describeReview(handoff: AssistantHandoff): ReviewAction | null {
  const href = handoff.href;
  if (/^\/account\/application-preview\/greenhouse\/[1-9][0-9]{0,17}$/.test(href)) {
    return { kind: "application", title: "Application preview", note: "Check your answers and any required fields. Nothing has been submitted." };
  }
  if (href === "/account/application-preview") {
    return { kind: "application", title: "Application review", note: "Review sample answers or find a live Greenhouse posting." };
  }
  if (href.startsWith("/account/leads?") && new URLSearchParams(href.slice("/account/leads?".length)).get("search") === "1") {
    return { kind: "search", title: "Job search", note: "Open the search to see the listings and their sources." };
  }
  if (href === "/account/outreach/campaign") {
    return { kind: "campaign", title: "Campaign preview", note: "Review the draft campaign. Its approval is a simulation." };
  }
  if (href === "/account/outreach") {
    return { kind: "outreach", title: "Outreach draft", note: "Open the draft workspace to review or edit it. No email has been sent." };
  }
  if (href === "/account/application-preview/profile") {
    return { kind: "profile", title: "Career profile", note: "Check what you’ve approved for use in application previews." };
  }
  return null;
}
