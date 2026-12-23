import Link from "next/link";
import { redirect } from "next/navigation";

import { ApplicationProfileWorkspace } from "../application-preview/profile/workspace";
import { postingFromPreviewLink, startApplicationHref } from "../applications/start-link";
import { LeadSearchWorkspace } from "../leads/workspace";
import { SearchOnboarding } from "../onboarding/onboarding-client";
import { getSearchPreferences } from "../onboarding/persistence";
import { getServerSession } from "@/server/auth/session";
import styles from "./assistant.module.css";
import { workspaceHref, type WorkspaceParams } from "./workspace-href";

export default async function AssistantPage({ searchParams }: { searchParams: Promise<WorkspaceParams> }) {
  const params = await searchParams;
  if (params.review === undefined) return null;
  // Links saved before campaigns and outreach had their own pages.
  if (params.review === "campaign") redirect("/account/campaigns");
  if (params.review === "outreach") redirect("/account/outreach");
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
  const pane = review === "leads" ? <LeadSearchWorkspace searchParams={params} embedded />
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
      </nav>
      {pane}
    </section>
  );
}
