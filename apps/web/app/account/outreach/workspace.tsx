import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { OutreachPilot, OutreachResearch } from "./pilot-client";
import { reviewDraftId } from "./review-location";
import styles from "./pilot.module.css";

type WorkspaceProps = { embedded?: boolean };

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
        <Heading>Outreach</Heading>
        <p>Check official company sources, then prepare and review a draft. Live delivery is not connected.</p>
      </header>
      <OutreachResearch embedded={embedded} />
      <OutreachPilot key={initialId ?? "latest-draft"} initialId={initialId} />
    </Container>
  );
}
