import type { AssistantHandoff } from "@/server/assistant/contract";

export type ReviewAction = {
  kind: "search" | "application" | "outreach" | "profile";
  title: string;
  note: string;
};

export function describeReview(handoff: AssistantHandoff): ReviewAction | null {
  const href = handoff.href;
  if (/^\/account\/application-preview\/greenhouse\/[1-9][0-9]{0,17}$/.test(href)) {
    return { kind: "application", title: "Application preview", note: "Check your answers and any required fields. Nothing has been submitted." };
  }
  if (href === "/account/application-preview") {
    return { kind: "application", title: "Application review", note: "Choose an opening from the job results to review its application." };
  }
  if (href.startsWith("/account/leads?") && new URLSearchParams(href.slice("/account/leads?".length)).get("search") === "1") {
    return { kind: "search", title: "Job search", note: "Open the search to see the listings and their sources." };
  }
  if (href === "/account/outreach") {
    return { kind: "outreach", title: "Outreach", note: "Choose a company, read its sources and write a draft. No email has been sent." };
  }
  if (href === "/account/campaigns") {
    return { kind: "outreach", title: "Campaigns", note: "Read every email before you approve it. Nothing is sent from this chat." };
  }
  if (href === "/account/application-preview/profile") {
    return { kind: "profile", title: "Career profile", note: "Check what you’ve approved for use in application previews." };
  }
  return null;
}
