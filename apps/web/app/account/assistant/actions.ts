"use server";

import { getServerSession } from "@/server/auth/session";
import { logger } from "@/server/observability/logger";

import type { CvSectionsProps } from "../cv/cv-sections";
import { readCvSections } from "../cv/read-cv-sections";

/** The signed-in person's saved CV and work facts, for the panel beside the chat. */
export async function readCv(): Promise<{ ok: true; cv: CvSectionsProps } | { ok: false; error: string }> {
  const session = await getServerSession();
  if (!session) return { ok: false, error: "You are signed out. Sign in again to continue." };
  try {
    return { ok: true, cv: await readCvSections(session) };
  } catch (error) {
    logger.error("chat_cv_read_failed", { error });
    return { ok: false, error: "Your saved CV could not be loaded. Try again." };
  }
}
