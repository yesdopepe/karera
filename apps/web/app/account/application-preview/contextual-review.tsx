import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { claimTogetherAttempt } from "@/server/assistant/together-budget";
import {
  defaultApplicationModel, draftApplications, eligibleQuestions, togetherCompletion, workSources,
} from "@/server/assistant/application-agent";
import { getApprovedApplicationContact } from "./profile/persistence";
import { getApprovedCvFacts } from "./profile/cv/persistence";
import { ContextualPanel, type DraftState } from "./contextual-panel";
import { getAuthRuntimeConfig } from "../../../server/auth/config";
import { createRankingCapabilityCodec } from "../../../server/assistant/job-ranking-capability";
import { rankedJobsEnabled } from "../../../server/assistant/job-ranking-http";
import { claimJobRankingReceipt } from "../../../server/assistant/job-ranking-once";

function enabled() {
  return process.env.KARERA_APPLICATION_AGENT === "together" && !!process.env.KARERA_ASSISTANT_TOGETHER_API_KEY;
}

export function ContextualReview({ ownerId, labels, jobTitle, postingScope }: {
  ownerId: string; labels: string[]; jobTitle?: string; postingScope?: string;
}) {
  const questions = eligibleQuestions(labels);
  if (!enabled() || !questions.length) return null;

  // Next encrypts the captured owner and public question set. Read current
  // approvals from storage at invocation, never from a client-supplied profile.
  async function prepare(_previous: DraftState, form: FormData): Promise<DraftState> {
    "use server";
    const unavailable = { message: "Drafts unavailable. Your existing answers are unchanged.", drafts: [] };
    const intended = form.getAll("share");
    if (!enabled() || intended.length !== 1 || (intended[0] !== "once" && intended[0] !== "ranked-once")) return unavailable;
    const proofValues = form.getAll("applicationEvidence");
    const fromRanking = intended[0] === "ranked-once";
    if (fromRanking ? proofValues.length !== 1 : proofValues.length !== 0) return unavailable;
    try {
      const session = await getServerSession();
      if (session?.user.id !== ownerId) return unavailable;
      const proofExpired = {
        message: "This posting’s CV permission expired or was already used. Run ranking again to get a new permission, or answer here.",
        drafts: [],
        clarificationAvailable: true as const,
      };
      const codec = fromRanking && postingScope && rankedJobsEnabled()
        ? createRankingCapabilityCodec(getAuthRuntimeConfig().secret) : null;
      const readRankedEvidence = () => codec && postingScope
        ? codec.readApplicationEvidence(ownerId, postingScope, proofValues[0]) : null;
      const ranked = fromRanking ? readRankedEvidence() : null;
      if (fromRanking && (!ranked || !await claimJobRankingReceipt(db, ownerId, {
        approvalId: ranked.applicationId, expiresAtMs: ranked.expiresAtMs,
      }))) return proofExpired;

      async function readSources() {
        if (fromRanking) {
          const current = readRankedEvidence();
          return { facts: current ? workSources(current.facts) : {},
            revisions: [current?.documentRevision ?? null, current?.applicationId ?? null] };
        }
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

  return <ContextualPanel key={JSON.stringify([ownerId, postingScope, questions])} questions={questions}
    jobTitle={jobTitle} postingScope={postingScope} prepare={prepare} />;
}
