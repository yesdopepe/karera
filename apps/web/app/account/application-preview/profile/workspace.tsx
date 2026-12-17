import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { reviewFromProfile } from "../../assistant/profile-journey";
import { workspaceHref, type WorkspaceParams } from "../../assistant/workspace-href";
import styles from "../greenhouse/greenhouse.module.css";
import { withdrawApplicationContact } from "./actions";
import { expectedYearWritesEnabled } from "./contact-schema";
import { getApprovedCvFacts } from "./cv/persistence";
import { WorkFactsReview } from "./cv/work-facts-review";
import { getApprovedApplicationContact } from "./persistence";
import { ProfileForm } from "./profile-form";
import { getSavedResumeMetadata, resumeVaultEnabled } from "./resume/persistence";
import { ResumeSettings } from "./resume/resume-settings";

export async function ApplicationProfileWorkspace({ embedded = false, params = {} }: { embedded?: boolean; params?: WorkspaceParams }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const vaultEnabled = resumeVaultEnabled();
  const [approved, work, resume] = await Promise.all([
    getApprovedApplicationContact(session.user.id),
    embedded ? getApprovedCvFacts(session.user.id) : null,
    vaultEnabled ? getSavedResumeMetadata(session.user.id).catch(() => "unavailable" as const) : null,
  ]);
  const review = embedded ? reviewFromProfile(params) : null;

  const Container = embedded ? "section" : "main";
  const Heading = embedded ? "h2" : "h1";
  const withdraw = withdrawApplicationContact.bind(null, embedded);
  return (
    <Container className={embedded ? styles.embedded : styles.page} aria-labelledby="application-profile-heading">
      <div className={embedded ? styles.embeddedFrame : styles.frame}>
        {!embedded && <nav className={styles.nav} aria-label="Application profile navigation">
          <Link href="/account/leads">← Back to job leads</Link>
          <Link href="/account">Your account</Link>
        </nav>}
        <header className={styles.hero}>
          <p className={styles.eyebrow}>Application review · Private profile</p>
          <Heading id="application-profile-heading">{embedded ? "Choose what Karera can reuse" : "Approve details for application previews"}</Heading>
          {embedded
            ? <p>Approve work facts and contact details separately. Nothing is sent to an employer.</p>
            : <p>Save application details once and see them suggested when you open a supported application. Karera does not use your sign-in details, fill an employer’s form, or submit anything.</p>}
        </header>
        {approved && <p role="status">Application details are approved for reuse.</p>}
        {review && <div className={styles.details}>
          <Link href={review} className={styles.jobLink} prefetch={false}>Reopen {params.board ? `Lever · ${params.board}` : "Greenhouse"} posting #{typeof params.job === "string" && params.board ? params.job.slice(0, 8) + "…" : params.job}</Link>
          <p>This starts a fresh review using saved facts. Unsaved answers stay in the original tab.</p>
        </div>}
        {embedded ? <details className={styles.details} open={params.facts === "work"}>
          <summary className={styles.clear} style={{ minHeight: 44 }}>Review work facts from a CV</summary>
          <WorkFactsReview approved={work} embedded />
        </details> : <p><Link href="/account/application-preview/profile/cv" prefetch={false}>Review work facts from a CV</Link></p>}
        <p><Link href={embedded ? workspaceHref("preferences") : "/account/onboarding"} prefetch={false}>Work preferences</Link><br />
          Manage the role, location, and arrangement you choose to reuse in Find jobs. This is separate from approved application details.</p>
        {vaultEnabled && (resume === "unavailable" ? (
          <section className={styles.details}>
            <h2>Saved CV file</h2>
            <p>Saved CV storage is temporarily unavailable. Your approved facts are unchanged.</p>
          </section>
        ) : <ResumeSettings initial={resume && { ...resume, updatedAt: resume.updatedAt.toISOString() }} />)}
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
