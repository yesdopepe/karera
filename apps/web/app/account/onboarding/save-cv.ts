import { maxSavedResumeBytes, resumeConsent, resumeRoute } from "../application-preview/profile/resume/contract";

export function canStoreCv(file: File): boolean {
  return /\.(?:pdf|docx)$/i.test(file.name) && file.size > 0 && file.size <= maxSavedResumeBytes;
}

/** Stores the original file in the account. Call only after the person ticked the box for it. */
export async function storeFirstCv(file: File): Promise<boolean> {
  try {
    const response = await fetch(resumeRoute, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Karera-Resume-Consent": resumeConsent,
        "X-Karera-Resume-Name": encodeURIComponent(file.name),
        "X-Karera-Resume-Revision": "none",
      },
      body: file,
    });
    return response.ok;
  } catch {
    return false;
  }
}
