import { filterQuery, readFilter } from "../jobs/filter-url";
import { isLeverBoard, isLeverPostingId } from "../../../server/leads/lever-boards";

export type WorkspaceParams = Record<string, string | string[] | undefined>;
export type WorkspaceView = "application" | "outreach" | "profile" | "preferences" | "campaign";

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
  return "/account/jobs" + filterQuery(readFilter(leadSearchFields(params)));
}

export function assistantWorkspaceHref(href: string, { inlineApplication = false } = {}) {
  const greenhouse = /^\/account\/application-preview\/greenhouse\/([1-9][0-9]{0,17})$/.exec(href);
  if (greenhouse?.[0] === href) {
    if (inlineApplication) return `/account/assistant?review=application&job=${greenhouse[1]}&inline=1`;
    return workspaceHref("application", { job: greenhouse[1] });
  }
  const lever = /^\/account\/application-preview\/lever\/([^/]+)\/([^/]+)$/.exec(href);
  if (lever?.[0] === href && isLeverBoard(lever[1]) && isLeverPostingId(lever[2])) {
    if (inlineApplication) return `/account/assistant?review=application&board=${lever[1]}&job=${lever[2]}&inline=1`;
    return workspaceHref("application", { board: lever[1], job: lever[2] });
  }
  if (href.startsWith("/account/leads?")) {
    const input = new URLSearchParams(href.slice("/account/leads?".length));
    return leadWorkspaceHref(Object.fromEntries(["search", "keyword", "location"].map((key) => {
      const values = input.getAll(key);
      return [key, values.length === 1 ? values[0] : undefined];
    })));
  }
  switch (href) {
    case "/account/leads": return "/account/jobs";
    case "/account/application-preview": return workspaceHref("application");
    case "/account/application-preview/profile": return workspaceHref("profile");
    case "/account/outreach": return workspaceHref("outreach");
    default: return href;
  }
}
