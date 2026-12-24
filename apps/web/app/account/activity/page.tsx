import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { LocalTime } from "@/app/account/campaigns/local-time";
import { EmptyState, LinkButton, PageHeader, RecordItem, RecordList, StatusTag } from "@/app/ui";
import { readActivity, type ActivityItem } from "@/server/account/activity";
import { activityFilters, type ActivityFilter } from "@/server/account/activity-words";
import { activityInput } from "@/server/api/rest";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";

import styles from "./activity.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activity | Karera" };

const labels: Record<ActivityFilter, string> = {
  all: "Everything", left: "Left Karera", applications: "Applications", emails: "Emails", research: "Research", account: "Account",
};
const nothing: Record<ActivityFilter, { title: string; text: string; href: string; action: string }> = {
  all: { title: "Nothing here yet", text: "Everything Karera does for you is listed here, with a clear mark on anything that was sent.", href: "/account/assistant", action: "Start a chat" },
  left: { title: "Nothing has left Karera", text: "No email was sent and no application was submitted. Both need your approval first.", href: "/account/activity", action: "Show everything" },
  applications: { title: "No applications yet", text: "Choose a job and Karera fills in its form for you to check.", href: "/account/jobs", action: "Find a job" },
  emails: { title: "No emails yet", text: "Emails are listed here once you approve them.", href: "/account/campaigns", action: "Open campaigns" },
  research: { title: "No companies yet", text: "Karera reads a company’s public website when you ask it to.", href: "/account/outreach", action: "Research a company" },
  account: { title: "No account changes yet", text: "Downloads, connected accounts and signed-out devices are listed here.", href: "/account/settings", action: "Open settings" },
};

const address = (filter: ActivityFilter, before?: string) => {
  const search = new URLSearchParams({ ...(filter === "all" ? {} : { show: filter }), ...(before ? { before } : {}) });
  return "/account/activity" + (search.size ? `?${search}` : "");
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const { show, before } = await searchParams;
  const filter = activityFilters.find((name) => name === show) ?? "all";
  // An edited link falls back to the newest page.
  const cursor = activityInput.shape.cursor.safeParse(before).data;
  const { items, nextCursor } = await readActivity(db, session.user.id, { filter, before: cursor });
  const empty = nothing[filter];

  return <>
    <PageHeader title="Activity" description="What Karera did for you. Each line says whether anything left Karera." />
    <nav aria-label="Filter activity" className={styles.filters}>
      <ul>{activityFilters.map((name) => <li key={name}>
        <Link href={address(name)} prefetch={false} aria-current={name === filter ? "page" : undefined}>{labels[name]}</Link>
      </li>)}</ul>
    </nav>
    {items.length ? <RecordList label={labels[filter]}>{items.map((item) => <Line key={item.id} item={item} />)}</RecordList>
      : cursor ? <EmptyState title="Nothing older" action={<LinkButton href={address(filter)}>Show the newest</LinkButton>}>You have reached the start of this list.</EmptyState>
        : <EmptyState title={empty.title} action={<LinkButton href={empty.href}>{empty.action}</LinkButton>}>{empty.text}</EmptyState>}
    {items.length > 0 && (cursor || nextCursor) && <nav aria-label="Pages of activity" className={styles.pages}>
      {cursor && <LinkButton href={address(filter)}>Show the newest</LinkButton>}
      {nextCursor && <LinkButton href={address(filter, nextCursor)}>Show older</LinkButton>}
    </nav>}
  </>;
}

function Line({ item }: { item: ActivityItem }) {
  return <RecordItem headingLevel={2} title={item.text} href={item.href ?? undefined}
    meta={<><LocalTime value={item.at} />{item.detail && <>. {item.detail}</>}</>}
    status={item.left === "yes" ? <StatusTag tone="success">Left Karera</StatusTag>
      : item.left === "maybe" ? <StatusTag tone="warning">May have left Karera</StatusTag>
        : item.attention ? <StatusTag tone="warning">Needs a look</StatusTag> : undefined} />;
}
