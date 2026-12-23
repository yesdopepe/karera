export type Destination = { href: string; label: string; icon: string };

export const destinations = [
  { href: "/account/assistant", label: "Assistant", icon: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2Z" },
  { href: "/account/jobs", label: "Jobs", icon: "M4 8h16v11H4zM9 8V5h6v3M4 13h16" },
  { href: "/account/applications", label: "Applications", icon: "M6 3h9l4 4v14H6zM9.5 11h6m-6 4h6" },
  { href: "/account/outreach", label: "Outreach", icon: "M3 5h18v14H3zM3 6l9 7 9-7" },
  { href: "/account/campaigns", label: "Campaigns", icon: "M4 6h10M4 12h10M4 18h6m5-1 2.2 2.2L21 15M18 5v5m-2.5-2.5h5" },
  { href: "/account/activity", label: "Activity", icon: "M12 7v5l3.2 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" },
  { href: "/account/settings", label: "Settings", icon: "M3 7h4m5 0h9M3 17h9m5 0h4M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Zm5 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z" },
] as const satisfies readonly Destination[];

/** The rest sit behind "More" on small screens, where only five targets fit. */
export const mobileDestinationCount = 4;

/**
 * "page" for the exact page, "true" for a page inside that part of Karera.
 * A sibling that only shares the first letters does not match.
 */
export function currentState(pathname: string, href: string): "page" | "true" | undefined {
  if (pathname === href) return "page";
  return pathname.startsWith(`${href}/`) ? "true" : undefined;
}
