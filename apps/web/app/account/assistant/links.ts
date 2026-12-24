const moved: Record<string, string> = {
  leads: "/account/jobs", preferences: "/account/settings/preferences", profile: "/account/settings/profile",
  outreach: "/account/outreach", campaign: "/account/campaigns", application: "/account/applications",
};

/** The old chat opened reviews with a query. Bookmarks and older messages still link there. */
export function movedLink(query: Record<string, string | string[] | undefined>): string | null {
  if (typeof query.review === "string" && Object.hasOwn(moved, query.review)) return moved[query.review] ?? null;
  return null;
}

export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, 40) ?? "";
