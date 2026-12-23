import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Notice, Section } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";

import { withdrawApplicationContact } from "../../application-preview/profile/actions";
import { expectedYearWritesEnabled } from "../../application-preview/profile/contact-schema";
import { getApprovedCvFacts } from "../../application-preview/profile/cv/persistence";
import { WorkFactsReview } from "../../application-preview/profile/cv/work-facts-review";
import { getApprovedApplicationContact } from "../../application-preview/profile/persistence";
import { ProfileForm } from "../../application-preview/profile/profile-form";
import { getSavedResumeMetadata, resumeVaultEnabled } from "../../application-preview/profile/resume/persistence";
import { ResumeSettings } from "../../application-preview/profile/resume/resume-settings";
import { RemoveDetails } from "./remove-details";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "CV and details | Karera" };

export default async function ProfileSettingsPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const vault = resumeVaultEnabled();
  const [contact, work, resume] = await Promise.all([
    getApprovedApplicationContact(session.user.id),
    getApprovedCvFacts(session.user.id),
    vault ? getSavedResumeMetadata(session.user.id).catch(() => "unavailable" as const) : null,
  ]);
  return <>
    <Section id="details" title="Details for applications"
      description="Karera fills these into application forms it prepares. You review every form before it is submitted.">
      <ProfileForm key={contact?.approvedAt ?? "empty"} approvedContact={contact?.contact ?? null} allowExpectedYear={expectedYearWritesEnabled()} />
      {contact && <RemoveDetails action={withdrawApplicationContact.bind(null, true)} />}
    </Section>
    {vault && <Section id="cv-file" title="CV file">
      {resume === "unavailable"
        ? <Notice tone="warning">Your saved CV could not be loaded. Reload the page to try again.</Notice>
        : <ResumeSettings initial={resume && { ...resume, updatedAt: resume.updatedAt.toISOString() }} />}
    </Section>}
    <Section id="work-facts" title="Work facts from your CV"
      description="Short facts Karera may use in answers and messages. Only the ones you approve are saved.">
      <WorkFactsReview approved={work} embedded />
    </Section>
  </>;
}
