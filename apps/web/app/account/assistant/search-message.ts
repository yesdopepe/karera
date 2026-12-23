import type { SearchPreferences } from "../onboarding/preferences";

/** The first message a person would type for their saved preferences, or null when they are too open. */
export function searchMessage({ role, location, workMode }: SearchPreferences): string | null {
  if (!role) return null;
  // "Data Engineer" reads as "data engineer" in a sentence; "AI" and "DevOps" stay.
  const title = role.replace(/(?<!\p{L})\p{Lu}\p{Ll}+(?!\p{L})/gu, (word) => word.toLowerCase());
  if (location) return `Find ${title} jobs in ${location}`;
  return workMode === "remote" ? `Find remote ${title} jobs` : `Find ${title} jobs`;
}
