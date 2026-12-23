import { postingFromPreviewLink, startApplicationHref } from "../applications/start-link";

export type WorkspaceParams = Record<string, string | string[] | undefined>;
export type WorkspaceView = "leads" | "outreach" | "profile" | "preferences" | "campaign";

const greenhouseJob = /^[1-9][0-9]{0,17}$/;

export function isGreenhouseWorkspaceJob(value: string) {
  return greenhouseJob.test(value) && value === value.trim();
}

export function workspaceHref(view: WorkspaceView, fields: Record<string, string> = {}) {
  const params = new URLSearchParams({ ...fields, review: view });
  // Keep the view readable and first in the URL.
  params.delete("review");
  const extra = params.toString();
  return `/account/assistant?review=${view}${extra ? "&" + extra : ""}#career-review`;
}

export function leadSearchFields(params: WorkspaceParams): Record<string, string> {
  if (params.search !== "1") return {};
  const fields: Record<string, string> = { search: "1" };
  for (const key of ["keyword", "location"] as const) {
    const value = params[key];
    if (typeof value === "string" && value.trim()) fields[key] = value.slice(0, 100).trim();
  }
  return fields;
}

export function leadWorkspaceHref(params: WorkspaceParams) {
  return workspaceHref("leads", leadSearchFields(params));
}

export function assistantWorkspaceHref(href: string) {
  const posting = postingFromPreviewLink(href);
  if (posting) return startApplicationHref(posting);
  if (href.startsWith("/account/leads?")) {
    const input = new URLSearchParams(href.slice("/account/leads?".length));
    return leadWorkspaceHref(Object.fromEntries(["search", "keyword", "location"].map((key) => {
      const values = input.getAll(key);
      return [key, values.length === 1 ? values[0] : undefined];
    })));
  }
  switch (href) {
    case "/account/leads": return workspaceHref("leads");
    case "/account/application-preview": return "/account/applications";
    case "/account/application-preview/profile": return workspaceHref("profile");
    case "/account/outreach": return workspaceHref("outreach");
    default: return href;
  }
}
