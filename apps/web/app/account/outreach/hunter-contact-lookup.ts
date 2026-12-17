export const reviewedHunterCompany = "docker-container-tooling";
export const reviewedHunterDomain = "docker.com";
export const hunterLookupRoute = "/api/outreach/contact-discovery";
const intent = "find-public-work-contacts";

type Candidate = { email: string; name: string; position: string; sourceUrl: string };
type Failure = "disabled" | "unavailable" | "daily-limit" | "provider-limited" | "recheck" | "sign-in-required";
export type HunterLookupResult =
  | { state: "available"; candidates: Candidate[] }
  | { state: Failure };

function record(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

// From this page's server-owned source check, not Hunter's result. An
// official site fetch establishes the company for lookup, not a vacancy.
export function confirmedHunterResearchKey(company: unknown): string | null {
  const preview = record(company);
  const check = record(preview?.sourceCheck);
  const source = record(check?.companySource);
  if (preview?.state !== "available" || preview.id !== reviewedHunterCompany ||
      check?.schema !== "karera-public-source-check/v1" || check.targetId !== reviewedHunterCompany ||
      typeof check.checkedAt !== "string" || !Number.isFinite(Date.parse(check.checkedAt)) ||
      source?.url !== "https://www.docker.com/company/" ||
      (source?.status !== "careers-link-confirmed" && source?.status !== "careers-link-unconfirmed") ||
      typeof source.responseSha256 !== "string" || !/^[0-9a-f]{64}$/.test(source.responseSha256)) return null;
  return check.checkedAt + ":" + source.responseSha256;
}

function sourceLink(input: unknown) {
  if (typeof input !== "string" || input.length > 2048 || /[\p{Cc}\p{Cf}]/u.test(input)) return null;
  try {
    const url = new URL(input);
    const sameCompany = url.hostname === reviewedHunterDomain || url.hostname.endsWith("." + reviewedHunterDomain);
    return sameCompany && url.protocol === "https:" && !url.username && !url.password && !url.port &&
      !url.search && !url.hash ? url.href : null;
  } catch {
    return null;
  }
}

function readCandidate(value: unknown): Candidate | null {
  const row = record(value);
  if (row?.kind !== "mailbox" || row.provider !== "hunter" || row.domain !== reviewedHunterDomain ||
      row.provenance !== "provider-reported-public" || row.verification !== "unverified" || row.canSend !== false ||
      typeof row.email !== "string" || row.email.length > 254 || !/^[^\s@<>]+@docker\.com$/i.test(row.email) ||
      typeof row.name !== "string" || !row.name.trim() || row.name.length > 200 ||
      typeof row.position !== "string" || !row.position.trim() || row.position.length > 200) return null;
  const sourceUrl = sourceLink(row.sourceUrl);
  return sourceUrl ? { email: row.email, name: row.name, position: row.position, sourceUrl } : null;
}

function readResponse(value: unknown, status: number): HunterLookupResult {
  const data = record(value);
  if (status === 200 && data?.state === "available") {
    const target = record(data.target);
    if (target?.companyId !== reviewedHunterCompany || target?.domain !== reviewedHunterDomain ||
        !Array.isArray(data.candidates) || data.candidates.length > 10) return { state: "unavailable" };
    const candidates = data.candidates.map(readCandidate);
    return candidates.some(candidate => candidate === null)
      ? { state: "unavailable" }
      : { state: "available", candidates: candidates.filter((candidate): candidate is Candidate => candidate !== null) };
  }
  if (status === 503 && data?.state === "disabled") return { state: "disabled" };
  if (status === 401 && data?.state === "sign-in-required") return { state: "sign-in-required" };
  if (status === 429 && data?.state === "daily-limit") return { state: "daily-limit" };
  if (status === 429 && data?.state === "provider-limited") return { state: "provider-limited" };
  if (status === 403 || status === 404 || status === 409) return { state: "recheck" };
  return { state: "unavailable" };
}

// Called only by the consent-labelled button. No retry, model or saved draft.
export async function requestHunterContacts(signal: AbortSignal, send: typeof fetch = fetch): Promise<HunterLookupResult> {
  try {
    const response = await send(hunterLookupRoute, {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent, companyId: reviewedHunterCompany, confirmDomain: reviewedHunterDomain }),
      signal,
    });
    return readResponse(await response.json(), response.status);
  } catch {
    return { state: "unavailable" };
  }
}
