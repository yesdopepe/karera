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

export function ContextualReview({ ownerId, labels }: { ownerId: string; labels: string[] }) {
  const questions = eligibleQuestions(labels);
  if (!enabled() || !questions.length) return null;

  // Next encrypts the captured owner and public question set. Read current
  // approvals from storage at invocation, never from a client-supplied profile.
  async function prepare(_previous: DraftState, form: FormData): Promise<DraftState> {
    "use server";
    const unavailable = { message: "Drafts unavailable. Your existing answers are unchanged.", drafts: [] };
    if (!enabled() || form.get("share") !== "once") return unavailable;
    try {
      const session = await getServerSession();
      if (session?.user.id !== ownerId) return unavailable;
      async function readSources() {
        const [work, details] = await Promise.all([getApprovedCvFacts(ownerId), getApprovedApplicationContact(ownerId)]);
        return workSources({ ...details?.contact, ...work?.facts });
      }
      const facts = await readSources();
      if (!Object.keys(facts).length) return { message: "Approve work or education facts in your application profile first.", drafts: [] };
      const complete = togetherCompletion(
        process.env.KARERA_ASSISTANT_TOGETHER_API_KEY!,
        process.env.KARERA_APPLICATION_MODEL?.trim() || defaultApplicationModel,
        async () => JSON.stringify(await readSources()) === JSON.stringify(facts) && claimTogetherAttempt(db, ownerId),
      );
      const drafts = await draftApplications(questions, facts, complete);
      if (JSON.stringify(await readSources()) !== JSON.stringify(facts)) return unavailable;
      return { drafts, message: drafts.length ? "Check each draft against the question before using it." :
        "No supported answers found. Review the questions manually." };
    } catch {
      return unavailable;
    }
  }

  return <ContextualPanel key={JSON.stringify([ownerId, questions])} questions={questions} prepare={prepare} />;
}
