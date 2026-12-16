import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { workspaceHref } from "../../assistant/workspace-href";
import styles from "../greenhouse/greenhouse.module.css";
import { withdrawApplicationContact } from "./actions";
import { expectedYearWritesEnabled } from "./contact-schema";
import { getApprovedApplicationContact } from "./persistence";
import { ProfileForm } from "./profile-form";

export async function ApplicationProfileWorkspace({ embedded = false }: { embedded?: boolean }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const approved = await getApprovedApplicationContact(session.user.id);

  const Container = embedded ? "section" : "main";
  const Heading = embedded ? "h2" : "h1";
  const withdraw = withdrawApplicationContact.bind(null, embedded);
  return (
    <Container className={styles.page} aria-labelledby="application-profile-heading">
      <div className={styles.frame}>
        {!embedded && <nav className={styles.nav} aria-label="Application profile navigation">
          <Link href="/account/leads">← Back to job leads</Link>
          <Link href="/account">Your account</Link>
        </nav>}
        <header className={styles.hero}>
          <p className={styles.eyebrow}>Application review · Private profile</p>
          <Heading id="application-profile-heading">Approve details for application previews</Heading>
          <p>Save application details once and see them suggested when you open a supported application. Karera does not use your sign-in details, fill an employer’s form, or submit anything.</p>
        </header>
        {approved && <p role="status">Application details are approved for reuse.</p>}
        <p><Link href="/account/application-preview/profile/cv" prefetch={false}
          target={embedded ? "_blank" : undefined} rel={embedded ? "noopener noreferrer" : undefined}>
          Review work facts from a CV{embedded ? " (opens in a new tab)" : ""}
        </Link></p>
        <p><Link href={embedded ? workspaceHref("preferences") : "/account/onboarding"} prefetch={false}>Work preferences</Link><br />
          Manage the role, location, and arrangement you choose to reuse in Find jobs. This is separate from approved application details.</p>
        <ProfileForm key={approved?.approvedAt ?? "empty"} approvedContact={approved?.contact ?? null} allowExpectedYear={expectedYearWritesEnabled()} />
        {approved && (
          <section className={styles.details} aria-labelledby="withdraw-details">
            <h2 id="withdraw-details">Stop reuse</h2>
            <p>Remove these approved details from Karera. Other profile data and your sign-in stay unchanged.</p>
            <form action={withdraw}>
              <button className={styles.clear} type="submit">Remove approved details</button>
            </form>
          </section>
        )}
      </div>
    </Container>
  );
}
