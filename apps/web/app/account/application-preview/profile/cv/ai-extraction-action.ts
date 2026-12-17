"use server";

import { randomUUID } from "node:crypto";
import { getAuthRuntimeConfig } from "../../../../../server/auth/config";
import { createRankingCapabilityCodec, type jobRankField } from "../../../../../server/assistant/job-ranking-capability";
import { rankedJobsEnabled } from "../../../../../server/assistant/job-ranking-http";
import type { z } from "zod";
import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import {
  candidateMemoryExtractionDisclosure,
  extractCandidateMemoryWithTogether,
  type CandidateExtractionResult,
} from "@/server/assistant/candidate-memory-together";

export type CvAiReviewState = {
  status: "idle" | "error" | "ready";
  message: string;
  records: Extract<CandidateExtractionResult, { status: "ready" }>["verified"]["records"];
  rankingProposal?: string;
  rankingOptions?: { recordId: string; field: z.infer<typeof jobRankField> }[];
};

function error(message: string): CvAiReviewState {
  return { status: "error", message, records: [] };
}

export async function prepareCvAiReview(_state: CvAiReviewState, form: FormData): Promise<CvAiReviewState> {
  const excerpts = form.getAll("excerpt");
  const decisions = form.getAll("decision");
  if (decisions.length !== 1 || decisions[0] !== "share-selected-text-once") {
    return error("Confirm you want to send the displayed excerpt for this extraction.");
  }
  const excerpt = excerpts[0];
  if (excerpts.length !== 1 || typeof excerpt !== "string" || !excerpt.trim() || excerpt.length > 4_000) {
    return error("Select a professional excerpt of 1–4,000 characters.");
  }
  // Refuse obvious contacts without silently rewriting the reviewed source.
  if (/@|https?:\/\/|www\.|(?:\+?\d[ ().-]*){10,}/iu.test(excerpt)) {
    return error("Remove contact details, links and long identifying numbers from the excerpt.");
  }
  try {
    const session = await getServerSession();
    if (!session) return error("Sign in to review a CV excerpt.");
    const ownerId = session.user.id;
    // One ephemeral excerpt, not the durable resume revision.
    const source = { documentRevision: randomUUID(), blocks: [{ id: "selected-excerpt", text: excerpt }] };
    const disclosure = candidateMemoryExtractionDisclosure(source);
    if (!disclosure) return error("Review the selected excerpt and try again.");
    const consent = { decision: "share-selected-text-once" as const, ...disclosure };
    const result = await extractCandidateMemoryWithTogether({ ownerId, source, consent }, {
      db,
      isConsentCurrent: async (currentOwner, currentConsent) => currentOwner === ownerId &&
        currentConsent.decision === consent.decision && currentConsent.documentRevision === consent.documentRevision &&
        currentConsent.sourceDigest === consent.sourceDigest && (await getServerSession())?.user.id === ownerId,
    });
    if (result.status === "ready") {
      const review: CvAiReviewState = {
        status: "ready",
        message: result.verified.records.length
          ? "Draft facts are ready to check. Nothing was saved."
          : "No supported facts were found in this excerpt. Nothing was saved.",
        records: result.verified.records,
      };
      const rankingMode = form.getAll("rankingContext");
      if (rankedJobsEnabled() && rankingMode.length === 1 && rankingMode[0] === "chat" && review.records.length) {
        try {
          // Proof only identifies a vetted proposal. Approval and separate
          // ranking consent are handled by the authenticated ranking route.
          const codec = createRankingCapabilityCodec(getAuthRuntimeConfig().secret);
          const prepared = codec.issueProposal(ownerId, result.verified);
          if (prepared) return { ...review, rankingProposal: prepared.capability, rankingOptions: prepared.options };
        } catch { /* Protect the local review even if optional ranking cannot be configured. */ }
      }
      return review;
    }
    if (result.status === "rate_limited") return error("AI usage is limited right now. Your review is unchanged.");
    if (result.status === "consent_stale" || result.status === "consent_required") {
      return error("Consent changed. Review the excerpt before requesting another extraction.");
    }
    if (result.status === "unsupported_output") return error("AI returned facts that couldn’t be verified against the excerpt. Nothing was saved.");
  } catch {
    // Never return or log the source excerpt, transport payload or exception.
  }
  return error("AI couldn’t check the excerpt. Your review is unchanged.");
}
