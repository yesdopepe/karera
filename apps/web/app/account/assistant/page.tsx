import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountTools } from "../account-tools";
import { ApplicationProfileWorkspace } from "../application-preview/profile/workspace";
import { GreenhouseReview } from "../application-preview/greenhouse/review";
import { LeverReview } from "../application-preview/lever/review";
import { LeadSearchWorkspace } from "../leads/workspace";
import { SearchOnboarding } from "../onboarding/onboarding-client";
import { getSearchPreferences } from "../onboarding/persistence";
import { OutreachWorkspace } from "../outreach/workspace";
import { OutreachPilot } from "../outreach/pilot-client";
import { reviewDraftId } from "../outreach/review-location";
import { getServerSession } from "@/server/auth/session";
import { selectedApplication } from "./active-application";
import { InlineOutreachReview, InlineReviewPane } from "./inline-review";
import styles from "./assistant.module.css";
import { leadWorkspaceHref, workspaceHref, type WorkspaceParams } from "./workspace-href";

export default async function AssistantPage({ searchParams }: { searchParams: Promise<WorkspaceParams> }) {
  const params = await searchParams;
  if (params.review === undefined) return null;
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  const review = params.review;
  if (review === "account") {
    return (
      <section id="career-review" className={styles.accountPane} tabIndex={-1} aria-labelledby="account-heading">
        <AccountTools email={session.user.email} embedded />
      </section>
    );
  }
  const selection = selectedApplication(params);
  const application = review === "application";
  const applicationReview = selection?.provider === "Greenhouse"
    ? <GreenhouseReview key={selection.key} jobId={selection.jobId} workspace activeScope={selection.key} />
    : selection?.provider === "Lever"
      ? <LeverReview key={selection.key} board={selection.board} jobId={selection.jobId} workspace activeScope={selection.key} />
      : null;
  if (params.inline === "1" && selection) {
    const resultsHref = params.search === "1" ? leadWorkspaceHref(params) : undefined;
    return <InlineReviewPane key={selection.key} provider={selection.provider} resultsHref={resultsHref}>
      {applicationReview}
    </InlineReviewPane>;
  }
  if (review === "outreach" && params.inline === "1") {
    const draftId = reviewDraftId(params.draft);
    return <InlineOutreachReview key={draftId ?? "invalid"}>
      {draftId ? <OutreachPilot initialId={draftId} inline /> : <p>Outreach draft not found.</p>}
    </InlineOutreachReview>;
  }
  const pane = review === "leads" ? <LeadSearchWorkspace searchParams={params} embedded />
    : review === "outreach" ? <OutreachWorkspace embedded draft={params.draft} researchFirst={params.research === "1"} />
    : review === "campaign" ? <div className={styles.reviewIntro}>
        <h2>Live campaigns aren’t connected yet</h2>
        <p>The sample campaign is retired. You can still <Link href={workspaceHref("outreach")} prefetch={false}>prepare a source-backed outreach draft</Link>.</p>
      </div>
    : review === "profile" ? <ApplicationProfileWorkspace embedded params={params} />
    : review === "preferences" ? <SearchOnboarding existing={await getSearchPreferences(session.user.id)} embedded />
    : applicationReview ? applicationReview
    : application && params.job === undefined && params.board === undefined
      ? <div className={styles.reviewIntro}>
          <h2>Prepare an application</h2>
          <p>Choose an opening from the job results. Karera suggests answers from your approved profile and asks before guessing on supported questions.</p>
          <p><Link href={workspaceHref("leads")} prefetch={false}>Find an opening</Link>{" · "}
            <Link href={workspaceHref("profile")} prefetch={false}>Manage approved details</Link></p>
        </div>
      : <div className={styles.reviewIntro}>
          <h2>Review not found</h2>
          <p>Open a review from this conversation, or <Link href={workspaceHref("leads")} prefetch={false}>find an opening</Link>.</p>
        </div>;

  return (
    <section id="career-review" className={styles.reviewPane} tabIndex={-1} aria-label="Career review">
      <nav className={styles.reviewControls} aria-label="Review navigation">
        <Link className={styles.reviewBack} href="/account/assistant#career-conversation" prefetch={false}>Back to conversation</Link>
        {application && params.search === "1" &&
          <Link className={styles.reviewBack} href={leadWorkspaceHref(params)} prefetch={false}>Back to job results</Link>}
      </nav>
      {pane}
    </section>
  );
}
