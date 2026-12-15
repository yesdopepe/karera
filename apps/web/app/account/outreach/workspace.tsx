import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { readCampaign } from "@/server/outreach/campaign-store";

import { CampaignClient } from "./campaign/campaign-client";
import { OutreachPilot, OutreachResearch } from "./pilot-client";
import { reviewDraftId } from "./review-location";
import styles from "./pilot.module.css";

type WorkspaceProps = { embedded?: boolean };

export async function CampaignWorkspace({ embedded = false }: WorkspaceProps) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  let content;
  try {
    const initial = await readCampaign(session.user.id);
    content = <CampaignClient key={initial?.id ?? "new-campaign"} initial={initial} />;
  } catch {
    content = <p className={styles.error} role="status">Campaign review is temporarily unavailable. Try again in a moment.</p>;
  }
  const Heading = embedded ? "h2" : "h1";
  const Container = embedded ? "div" : "main";
  return (
    <Container className={embedded ? styles.workspace : styles.page}>
      <header className={embedded ? styles.workspaceIntro : styles.hero}>
        {!embedded && <Link href="/account">← Your account</Link>}
        {!embedded && <p className={styles.eyebrow}>KARERA WORKSPACE</p>}
        <Heading>Outreach campaign dry run</Heading>
        <p>Review a small batch of sample drafts and a follow-up plan. Approval saves a simulation receipt only. No mail goes out and nothing is scheduled.</p>
      </header>
      {content}
    </Container>
  );
}

export async function OutreachWorkspace({ draft, embedded = false }: WorkspaceProps & { draft?: unknown }) {
  if (!(await getServerSession())) redirect("/sign-in");
  const initialId = reviewDraftId(draft);
  const Heading = embedded ? "h2" : "h1";
  const Container = embedded ? "div" : "main";
  return (
    <Container className={embedded ? styles.workspace : styles.page}>
      <header className={embedded ? styles.workspaceIntro : styles.hero}>
        {!embedded && <Link href="/account">← Your account</Link>}
        {!embedded && <p className={styles.eyebrow}>KARERA WORKSPACE</p>}
        <Heading>Outreach pilot</Heading>
        <p>Review a research-backed sample draft for ikas. Approving it saves a receipt to your account. No email is sent.</p>
      </header>
      <OutreachPilot key={initialId ?? "latest-draft"} initialId={initialId} />
      <OutreachResearch embedded={embedded} />
    </Container>
  );
}
