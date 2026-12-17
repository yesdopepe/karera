import { selectedApplication } from "./active-application";
import { leadSearchFields, workspaceHref, type WorkspaceParams } from "./workspace-href";

// Only the selected public posting and supported search filters cross tabs.
// Never round-trip a caller-supplied return URL or any application answers.
function postingFields(params: WorkspaceParams) {
  const selection = selectedApplication(params);
  if (!selection) return null;
  const fields: Record<string, string> = { job: selection.jobId };
  if (selection.provider === "Lever") fields.board = selection.board;
  if (params.inline === "1") fields.inline = "1";
  return { ...fields, ...leadSearchFields(params) };
}

export function profileFromReview(query: Pick<URLSearchParams, "getAll">, work: boolean) {
  const params: WorkspaceParams = {};
  for (const name of ["review", "job", "board", "inline", "search", "keyword", "location"]) {
    const values = query.getAll(name);
    params[name] = values.length > 1 ? values : values[0];
  }
  return workspaceHref("profile", { ...postingFields(params), ...(work ? { facts: "work" } : {}) });
}

export function reviewFromProfile(params: WorkspaceParams) {
  if (params.review !== "profile") return null;
  const fields = postingFields({ ...params, review: "application" });
  if (!fields) return null;
  const href = workspaceHref("application", fields);
  return fields.inline ? href.split("#")[0] : href;
}
