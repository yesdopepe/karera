import Link from "next/link";
import { redirect } from "next/navigation";

import { ApplicationProfileWorkspace } from "../application-preview/profile/workspace";
import { GreenhouseReview } from "../application-preview/greenhouse/review";
import { LeverReview } from "../application-preview/lever/review";
import { LeadSearchWorkspace } from "../leads/workspace";
import { OutreachWorkspace } from "../outreach/workspace";
import { getServerSession } from "@/server/auth/session";
import { isLeverBoard, isLeverPostingId } from "@/server/leads/lever-boards";
import styles from "./assistant.module.css";
import { isGreenhouseWorkspaceJob, leadWorkspaceHref, workspaceHref, type WorkspaceParams } from "./workspace-href";

export default async function AssistantPage({ searchParams }: { searchParams: Promise<WorkspaceParams> }) {
  const params = await searchParams;
  if (params.review === undefined) return null;
  if (!(await getServerSession())) redirect("/sign-in");

  const review = params.review;
  const job = typeof params.job === "string" ? params.job : "";
  const application = review === "application";
  const pane = review === "leads" ? <LeadSearchWorkspace searchParams={params} embedded />
    : review === "outreach" ? <OutreachWorkspace embedded draft={params.draft} />
    : review === "campaign" ? <div className={styles.reviewIntro}>
        <h2>Live campaigns aren’t connected yet</h2>
        <p>The sample campaign is retired. You can still <Link href={workspaceHref("outreach")} prefetch={false}>prepare a source-backed outreach draft</Link>.</p>
      </div>
    : review === "profile" ? <ApplicationProfileWorkspace embedded />
    : application && params.board === undefined && isGreenhouseWorkspaceJob(job)
      ? <GreenhouseReview key={job} jobId={job} workspace />
    : application && typeof params.board === "string" && isLeverBoard(params.board) && isLeverPostingId(job)
      ? <LeverReview key={`${params.board}/${job}`} board={params.board} jobId={job} workspace />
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
    <section id="career-review" className={styles.reviewPane} aria-label="Career review">
      <nav className={styles.reviewControls} aria-label="Review navigation">
        <Link className={styles.reviewBack} href="/account/assistant#career-conversation" prefetch={false}>Back to conversation</Link>
        {application && params.search === "1" &&
          <Link className={styles.reviewBack} href={leadWorkspaceHref(params)} prefetch={false}>Back to job results</Link>}
      </nav>
      {pane}
    </section>
  );
}
