import Link from "next/link";
import { redirect } from "next/navigation";

import { ApplicationProfileWorkspace } from "../application-preview/profile/workspace";
import { postingFromPreviewLink, startApplicationHref } from "../applications/start-link";
import { LeadSearchWorkspace } from "../leads/workspace";
import { SearchOnboarding } from "../onboarding/onboarding-client";
import { getSearchPreferences } from "../onboarding/persistence";
import { OutreachWorkspace } from "../outreach/workspace";
import { OutreachPilot } from "../outreach/pilot-client";
import { reviewDraftId } from "../outreach/review-location";
import { getServerSession } from "@/server/auth/session";
import { InlineOutreachReview } from "./inline-review";
import styles from "./assistant.module.css";
import { workspaceHref, type WorkspaceParams } from "./workspace-href";

export default async function AssistantPage({ searchParams }: { searchParams: Promise<WorkspaceParams> }) {
  const params = await searchParams;
  // Campaign planning stays in the conversation; the route opens its existing panel.
  if (params.review === undefined || params.review === "campaign") return null;
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  const review = params.review;
  // Applications have their own page. Older chats still link here.
  if (review === "application") {
    const { job, board } = params;
    const posting = typeof job === "string" && !Array.isArray(board)
      ? postingFromPreviewLink("/account/application-preview/" + (board ? `lever/${board}/${job}` : `greenhouse/${job}`)) : null;
    redirect(posting ? startApplicationHref(posting) : "/account/applications");
  }
  if (review === "outreach" && params.inline === "1") {
    const draftId = reviewDraftId(params.draft);
    return <InlineOutreachReview key={draftId ?? "invalid"}>
      {draftId ? <OutreachPilot initialId={draftId} inline /> : <p>Outreach draft not found.</p>}
    </InlineOutreachReview>;
  }
  const pane = review === "leads" ? <LeadSearchWorkspace searchParams={params} embedded />
    : review === "outreach" ? <OutreachWorkspace embedded draft={params.draft} researchFirst={params.research === "1"} />
    : review === "profile" ? <ApplicationProfileWorkspace embedded params={params} />
    : review === "preferences" ? <SearchOnboarding existing={await getSearchPreferences(session.user.id)} />
    : <div className={styles.reviewIntro}>
          <h2>Review not found</h2>
          <p>Open a review from this conversation, or <Link href={workspaceHref("leads")} prefetch={false}>find an opening</Link>.</p>
        </div>;

  return (
    <section id="career-review" className={styles.reviewPane} tabIndex={-1} aria-label="Career review">
      <nav className={styles.reviewControls} aria-label="Review navigation">
        <Link className={styles.reviewBack} href="/account/assistant#career-conversation" prefetch={false}>Back to conversation</Link>
        {review === "outreach" && <Link className={styles.reviewBack} href={workspaceHref("campaign")} prefetch={false}>Back to campaign planner</Link>}
      </nav>
      {pane}
    </section>
  );
}
