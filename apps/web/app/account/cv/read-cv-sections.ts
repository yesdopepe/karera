import type { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { llmConfigured } from "@/server/llm/client";
import { listFacts } from "@/server/research/facts";

import { getSavedResumeMetadata } from "../application-preview/profile/resume/persistence";
import type { CvSectionsProps } from "./cv-sections";

type Session = NonNullable<Awaited<ReturnType<typeof getServerSession>>>;

/** The saved CV and facts of the signed-in person, for Settings and the panel beside the chat. */
export async function readCvSections({ user }: Session): Promise<CvSectionsProps> {
  const [resume, facts] = await Promise.all([
    getSavedResumeMetadata(user.id).then((saved) => saved && { ...saved, updatedAt: saved.updatedAt.toISOString() }, () => "unavailable" as const),
    listFacts(db, user.id),
  ]);
  return { resume, facts, personName: user.name, canSuggest: llmConfigured() };
}
