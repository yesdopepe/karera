import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { claimTogetherAttempt } from "@/server/assistant/together-budget";
import {
  defaultApplicationModel, draftApplications, eligibleQuestions, togetherCompletion, workSources,
} from "@/server/assistant/application-agent";
import { getApprovedApplicationContact } from "./profile/persistence";
import { getApprovedCvFacts } from "./profile/cv/persistence";
import { ContextualPanel, type DraftState } from "./contextual-panel";

function enabled() {
  return process.env.KARERA_APPLICATION_AGENT === "together" && !!process.env.KARERA_ASSISTANT_TOGETHER_API_KEY;
}

export function ContextualReview({ ownerId, labels, jobTitle }: { ownerId: string; labels: string[]; jobTitle?: string }) {
  const questions = eligibleQuestions(labels);
  if (!enabled() || !questions.length) return null;

  // Next encrypts the captured owner and public question set. Read current
  // approvals from storage at invocation, never from a client-supplied profile.
  async function prepare(_previous: DraftState, form: FormData): Promise<DraftState> {
    "use server";
    const unavailable = { message: "Drafts unavailable. Your existing answers are unchanged.", drafts: [] };
    if (!enabled() || (form.getAll("share").length !== 1 || form.get("share") !== "once")) return unavailable;
    try {
      const session = await getServerSession();
      if (session?.user.id !== ownerId) return unavailable;
      async function readSources() {
        const [work, details] = await Promise.all([getApprovedCvFacts(ownerId), getApprovedApplicationContact(ownerId)]);
        return {
          facts: workSources({ ...details?.contact, ...work?.facts }),
          revisions: [work?.approvedAt ?? null, details?.approvedAt ?? null],
        };
      }
      const snapshot = await readSources();
      const stamp = JSON.stringify(snapshot);
      if (!Object.keys(snapshot.facts).length) return {
        message: "Approve work or education facts, or answer this question yourself.",
        drafts: [], clarificationAvailable: true,
      };
      async function stillApproved() {
        return (await getServerSession())?.user.id === ownerId &&
          JSON.stringify(await readSources()) === stamp;
      }
      const complete = togetherCompletion(
        process.env.KARERA_ASSISTANT_TOGETHER_API_KEY!,
        process.env.KARERA_APPLICATION_MODEL?.trim() || defaultApplicationModel,
        async () => {
          if (!await stillApproved() || !await claimTogetherAttempt(db, ownerId)) return false;
          // The quota update can wait behind concurrent runs. Recheck after
          // it, before the transport receives this snapshot.
          return stillApproved();
        },
      );
      const drafts = await draftApplications(questions, snapshot.facts, complete);
      if (!await stillApproved()) return unavailable;
      return { drafts, clarificationAvailable: true, message: drafts.length ? "Check each draft against the question before using it." :
        "The approved facts don’t answer this question." };
    } catch {
      return unavailable;
    }
  }

  return <ContextualPanel key={JSON.stringify([ownerId, questions])} questions={questions} jobTitle={jobTitle} prepare={prepare} />;
}
