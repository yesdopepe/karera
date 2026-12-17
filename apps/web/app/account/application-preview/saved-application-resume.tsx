import { getServerSession } from "@/server/auth/session";

import { resumeRoute } from "./profile/resume/contract";
import { getSavedResumeMetadata, resumeVaultEnabled } from "./profile/resume/persistence";

// This only downloads the signed-in owner's chosen revision. Selecting it on
// the official form is a separate, user-controlled step. No employer receives
// anything from this link.
export async function SavedApplicationResume() {
  if (!resumeVaultEnabled()) return null;

  const session = await getServerSession();
  if (!session?.user.id) return null;
  // An unavailable vault must not break the application review itself.
  const saved = await getSavedResumeMetadata(session.user.id).catch(() => null);
  if (!saved) return null;

  const query = new URLSearchParams({ revision: saved.id });
  return (
    <span>
      {" · "}
      <a download target="_blank" rel="noopener noreferrer" href={`${resumeRoute}?${query}`}>Download saved CV</a>
      {" to attach on the official form"}
    </span>
  );
}
