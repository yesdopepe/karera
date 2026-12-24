import { resumeRoute, type SavedResumeMetadata } from "../application-preview/profile/resume/contract";

export type SavedCv = Omit<SavedResumeMetadata, "updatedAt"> & { updatedAt: string };

/** The file the person saved, read back from their account, so they never have to choose it again. */
export async function openSavedCv(cv: Pick<SavedCv, "id" | "filename" | "mimeType">): Promise<File> {
  let response: Response;
  try {
    response = await fetch(`${resumeRoute}?revision=${cv.id}`, { credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new Error("Could not reach Karera. Check your connection and try again.");
  }
  if (response.status === 404) throw new Error("Your saved CV was changed or removed. Reload the page.");
  if (!response.ok) throw new Error("Your saved CV could not be opened. Try again.");
  return new File([await response.blob()], cv.filename, { type: cv.mimeType });
}
