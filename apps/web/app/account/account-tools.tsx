import Link from "next/link";

import { KareraMark } from "./assistant/karera-mark";
import { workspaceHref } from "./assistant/workspace-href";
import { SignOutButton } from "./sign-out-button";
import styles from "./account-tools.module.css";

const shortcuts = [
  ["leads", "Find job leads", "Compare roles and open the original postings."],
  ["application", "Preview application answers", "Choose an opening and check what still needs your input."],
  ["profile", "Manage application facts", "Choose which details Karera can reuse in applications."],
  ["outreach", "Review source-backed outreach", "Check the evidence behind a draft before you approve it."],
] as const;

export function AccountTools({ email, embedded = false }: { email: string; embedded?: boolean }) {
  const Title = embedded ? "h2" : "h1";
  const Heading = embedded ? "h3" : "h2";
  return (
    <div className={styles.tools}>
      <Title id="account-heading"><span className={styles.mark}><KareraMark /></span>Your account</Title>
      <p>Signed in as <bdi>{email}</bdi></p>
      <Link href={embedded ? "/account/assistant#career-conversation" : "/account/assistant"}
        className={styles.open} prefetch={false}>Open career workspace</Link>
      <nav aria-labelledby="career-tools">
        <Heading id="career-tools">Career tools</Heading>
        <ul>
          {shortcuts.map(([key, label, hint]) => (
            <li key={key}>
              <Link href={workspaceHref(key)} prefetch={false} aria-label={label} aria-describedby={`hint-${key}`}>
                <span>{label}<span id={`hint-${key}`} className={styles.hint}>{hint}</span></span>
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="m6 3 5 5-5 5" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <SignOutButton />
    </div>
  );
}
