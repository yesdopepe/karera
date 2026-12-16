import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { OutreachPilot, OutreachResearch } from "./pilot-client";
import { reviewDraftId } from "./review-location";
import styles from "./pilot.module.css";

type WorkspaceProps = { embedded?: boolean; researchFirst?: boolean };

export async function OutreachWorkspace({ draft, embedded = false, researchFirst = false }: WorkspaceProps & { draft?: unknown }) {
  if (!(await getServerSession())) redirect("/sign-in");
  const initialId = reviewDraftId(draft);
  const Heading = embedded ? "h2" : "h1";
  const reviewFirst = Boolean(initialId) && !researchFirst;
  const research = <OutreachResearch embedded={embedded} reviewingDraft={reviewFirst} />;
  const review = <OutreachPilot key={initialId ?? "latest-draft"} initialId={initialId} />;
  const content = (
    <>
      <header className={embedded ? styles.workspaceIntro : styles.hero}>
        {!embedded && <Link href="/account">← Your account</Link>}
        <Heading>Outreach</Heading>
        <p>Review company evidence and draft outreach. This workspace cannot send email.</p>
      </header>
      {reviewFirst ? <>{review}{research}</> : <>{research}{review}</>}
    </>
  );
  return embedded
    ? <div className={styles.workspace}>{content}</div>
    : <main className={styles.page}><div className={styles.frame}>{content}</div></main>;
}
