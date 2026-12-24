import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { LocalTime } from "@/app/account/campaigns/local-time";
import { DescriptionList, LinkButton, RecordItem, RecordList, Section, type DescriptionItem } from "@/app/ui";
import { retention } from "@/server/account/purge";
import { listSessions } from "@/server/account/sessions";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { account } from "@/server/db/schema";

import { DeleteAccount, DownloadData, SignOutDevice } from "./controls";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Privacy and data | Karera" };

/** Kept in step with docs/SECURITY_CHECKLIST.md, which lists every outside address. */
const services: DescriptionItem[] = [
  { term: "Together AI", detail: "Runs the language model. It receives your messages, the parts of your CV and answers a task needs, and public job and company text." },
  { term: "Hunter", detail: "Finds and checks work email addresses. It receives a company’s web address, or a contact’s name and address. It never receives your details." },
  { term: "Google", detail: "Only if you sign in with Google or connect Gmail. Gmail sends the emails you approve, and Karera checks for replies to them." },
  { term: "Employer sites", detail: "Receive an application only after you approve the exact answers." },
];

const kept: DescriptionItem[] = [
  { term: "People Karera finds", detail: `${retention.contactDays} days. The email they were sent keeps its date, but not their name or address. Chat messages about them are cleared.` },
  { term: "Activity", detail: `${retention.activityDays} days` },
  { term: "Do-not-contact list", detail: "Until you delete your account, so that nobody on it is written to again" },
  { term: "CV, answers, drafts and chats", detail: "Until you remove them or delete your account" },
];

export default async function Page() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const userId = session.user.id;
  const [sessions, [password]] = await Promise.all([
    listSessions(db, userId, session.session.id),
    db.select({ id: account.id }).from(account).where(and(eq(account.userId, userId), eq(account.providerId, "credential"))).limit(1),
  ]);

  return <>
    <Section id="your-data" title="Your data">
      <RecordList label="Your data">
        <RecordItem title="Download your data" meta="A file with your CV, answers, chats, drafts and activity. Passwords and connection keys are left out."
          actions={<DownloadData />} />
        <RecordItem title="CV and saved details" meta="See, change or remove what Karera uses in applications."
          actions={<LinkButton href="/account/settings/profile">Review</LinkButton>} />
        <RecordItem title="Activity" meta="See what Karera did and what was sent."
          actions={<LinkButton href="/account/activity">Open</LinkButton>} />
      </RecordList>
    </Section>
    <Section id="devices" title="Signed-in devices" description="Sign out a device you do not recognise, then change your password.">
      <RecordList label="Signed-in devices">{sessions.map((item) => <RecordItem key={item.id} title={item.device}
        meta={<>{item.current ? "This device. " : ""}Signed in <LocalTime value={item.signedInAt} />. Last used <LocalTime value={item.lastUsedAt} />.</>}
        actions={item.current ? undefined : <SignOutDevice sessionId={item.id} device={item.device} />} />)}</RecordList>
    </Section>
    <Section id="storage-time" title="How long Karera keeps things"><DescriptionList items={kept} /></Section>
    <Section id="services" title="Who receives data" description="Karera sends only what a task needs, and sells nothing."><DescriptionList items={services} /></Section>
    <Section id="delete" title="Delete">
      <RecordList label="Delete">
        <RecordItem title="Delete account and data" meta="Deletes your CV, answers, chats, drafts and planned emails, and disconnects Gmail. Emails and applications already sent cannot be taken back."
          actions={<DeleteAccount hasPassword={Boolean(password)} email={session.user.email} />} />
      </RecordList>
    </Section>
  </>;
}
