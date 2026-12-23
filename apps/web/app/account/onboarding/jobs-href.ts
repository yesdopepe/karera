import type { SearchPreferences } from "./preferences";

/** Opens Jobs with the saved terms already searched, so the first screen has results. */
export function jobsHref({ role, location, workMode }: SearchPreferences): string {
  const place = location || (workMode === "remote" ? "remote" : "");
  if (!role && !place) return "/account/jobs";
  const params = new URLSearchParams({ search: "1" });
  if (role) params.set("keyword", role);
  if (place) params.set("location", place);
  return `/account/jobs?${params}`;
}
