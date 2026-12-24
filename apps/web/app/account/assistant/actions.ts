"use server";

import type { ComponentProps } from "react";

import { getServerSession } from "@/server/auth/session";
import { logger } from "@/server/observability/logger";

import { getApprovedCvFacts } from "../application-preview/profile/cv/persistence";
import { getSavedResumeMetadata } from "../application-preview/profile/resume/persistence";
import type { CvPanel } from "./cv-panel";

type Cv = ComponentProps<typeof CvPanel>;

/** The signed-in person's saved CV and work facts, for the panel beside the chat. */
export async function readCv(): Promise<{ ok: true; cv: Cv } | { ok: false; error: string }> {
  const session = await getServerSession();
  if (!session) return { ok: false, error: "You are signed out. Sign in again to continue." };
  try {
    const [resume, facts] = await Promise.all([getSavedResumeMetadata(session.user.id), getApprovedCvFacts(session.user.id)]);
    return { ok: true, cv: { resume: resume && { ...resume, updatedAt: resume.updatedAt.toISOString() }, facts } };
  } catch (error) {
    logger.error("chat_cv_read_failed", { error });
    return { ok: false, error: "Your saved CV could not be loaded. Try again." };
  }
}
