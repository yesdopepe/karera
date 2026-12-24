import { BriefcaseIcon, Building2Icon, ClockIcon, FileTextIcon, MailIcon, type LucideIcon } from "lucide-react";

export type Destination = { href: string; label: string; icon: LucideIcon; /** Which records can put the dot here. */ needs?: "applications" | "campaigns" };

export const chatHome = "/account/assistant";
export const settingsHref = "/account/settings";

export const destinations = [
  { href: "/account/jobs", label: "Jobs", icon: BriefcaseIcon },
  { href: "/account/applications", label: "Applications", icon: FileTextIcon, needs: "applications" },
  { href: "/account/outreach", label: "Companies", icon: Building2Icon },
  { href: "/account/campaigns", label: "Campaigns", icon: MailIcon, needs: "campaigns" },
  { href: "/account/activity", label: "Activity", icon: ClockIcon },
] as const satisfies readonly Destination[];

/** Inside a part of Karera, or on its first page. A sibling that only shares the first letters does not match. */
export const isCurrent = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** The chat an address points at, if any. */
export const openChatId = (pathname: string) => isCurrent(pathname, chatHome) ? pathname.slice(chatHome.length + 1).split("/")[0] || null : null;
