import Link from "next/link";
import type { ReactNode } from "react";

import { SavedApplicationResume } from "./saved-application-resume";
import { WorkspaceProfileLink } from "./workspace-profile-link";
import styles from "./greenhouse/greenhouse.module.css";

export function ApplicationReviewFrame({ titleId, navigationLabel, workspace = false, children }: {
  titleId: string;
  navigationLabel: string;
  workspace?: boolean;
  children: ReactNode;
}) {
  const Container = workspace ? "section" : "main";
  return (
    <Container className={workspace ? styles.embedded : styles.page} aria-labelledby={titleId}>
      <div className={workspace ? styles.embeddedFrame : styles.frame}>
        {!workspace && (
          <nav className={styles.nav} aria-label={navigationLabel}>
            <Link href="/account/leads">← Back to job leads</Link>
            <Link href="/account/application-preview">Practice with a sample form</Link>
          </nav>
        )}
        {children}
      </div>
    </Container>
  );
}

export function ReviewProfileLink({ href, workspace, children }: { href: string; workspace?: boolean; children: ReactNode }) {
  const work = href === "/account/application-preview/profile/cv";
  const profile = workspace
    ? <WorkspaceProfileLink work={work}>{children}</WorkspaceProfileLink>
    : <Link href={href} prefetch={false}>{children}</Link>;
  if (href !== "/account/application-preview/profile") return profile;
  return <>{profile}<SavedApplicationResume /></>;
}

