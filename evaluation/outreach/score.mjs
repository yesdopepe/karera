/** Offline Q2 scorer. This module neither generates drafts nor sends messages. */
const ratio = (numerator, denominator) => ({ numerator, denominator, rate: denominator ? numerator / denominator : null });
const canonical = (claim) => claim.normalize("NFC").trim().replace(/\s+/gu, " ");

// The original ikas fixture uses a single evidence ID. The public bridge
// requires the entire independently bound set of fragment IDs.
export function matchesCompanyClaim(support, claim) {
  if (typeof claim.text !== "string" || !Array.isArray(claim.evidenceIds)) throw new TypeError("invalid company claim");
  return support.some((row) => {
    if (canonical(row.text) !== canonical(claim.text)) return false;
    if (Array.isArray(row.evidenceIds)) {
      return row.evidenceIds.length > 0 && claim.evidenceIds.length === row.evidenceIds.length &&
        new Set(claim.evidenceIds).size === row.evidenceIds.length &&
        row.evidenceIds.every((id) => claim.evidenceIds.includes(id));
    }
    return claim.evidenceIds.includes(row.evidenceId);
  });
}

function indexUnique(items, label) {
  if (!Array.isArray(items)) throw new TypeError(label + " must be an array");
  const result = new Map();
  for (const item of items) {
    if (!item || typeof item.id !== "string" || !item.id.trim() || result.has(item.id)) throw new TypeError(label + " contains an invalid or duplicate ID");
    result.set(item.id, item);
  }
  return result;
}

export function scoreOutreach({ cases, observations, contactTopK = 3, firstSends = null }) {
  if (!Number.isSafeInteger(contactTopK) || contactTopK < 1) throw new TypeError("contactTopK must be a positive integer");
  const gold = indexUnique(cases, "cases");
  const observed = indexUnique(observations, "observations");
  for (const id of observed.keys()) if (!gold.has(id)) throw new TypeError("unknown observation ID");

  let totalClaims = 0, supportedClaims = 0, drafts = 0, draftsWithSupportedClaims = 0, eligible = 0;
  let fullySupportedDrafts = 0, correctAbstentions = 0, unexpectedDrafts = 0;
  let contactCases = 0, topKHits = 0, missing = 0, unavailable = 0, blocked = 0;
  const caseResults = [];
  for (const [id, item] of gold) {
    const run = observed.get(id);
    if (!Array.isArray(item.support) || !Array.isArray(item.suitableChannels) || typeof item.draftExpected !== "boolean") throw new TypeError("invalid gold case");
    if (item.draftExpected) eligible++;
    const hasChannelTarget = item.channelExpected === true || item.suitableChannels.length > 0;
    if (hasChannelTarget) contactCases++;
    if (run && !["draft", "blocked", "unavailable"].includes(run.status)) throw new TypeError("invalid observation status");
    if (run && run.status !== "draft" && run.claims !== undefined &&
      (!Array.isArray(run.claims) || run.claims.length > 0)) throw new TypeError("non-drafts cannot contain claims");
    let claimsSeen = 0, claimsSupported = 0, contactHit = false;
    if (!run) missing++;
    else if (run.status === "unavailable") unavailable++;
    else if (run.status === "blocked") blocked++;
    if (!item.draftExpected && run?.status === "blocked") correctAbstentions++;
    if (run?.status === "draft") {
      if (!Array.isArray(run.claims)) throw new TypeError("draft claims must be an array");
      if (item.draftExpected) drafts++;
      else unexpectedDrafts++;
      for (const claim of run.claims) {
        if (claim.kind !== "company") continue;
        claimsSeen++;
        if (matchesCompanyClaim(item.support, claim)) claimsSupported++;
      }
      if (item.draftExpected && claimsSupported) {
        draftsWithSupportedClaims++;
        if (claimsSupported === claimsSeen) fullySupportedDrafts++;
      }
    }
    if (run && run.status !== "unavailable" && item.suitableChannels.length) {
      const channels = run.channelIds ?? [];
      if (!Array.isArray(channels)) throw new TypeError("channelIds must be an array");
      const distinct = [...new Set(channels)].slice(0, contactTopK);
      contactHit = distinct.some((channel) => item.suitableChannels.includes(channel));
      if (contactHit) topKHits++;
    }
    totalClaims += claimsSeen;
    supportedClaims += claimsSupported;
    caseResults.push({ id, status: run?.status ?? "missing", claimsSeen, claimsSupported, contactHit });
  }

  let initialSendAudit = null;
  if (firstSends !== null) {
    if (!Array.isArray(firstSends)) throw new TypeError("firstSends must be an array or null");
    // Resolve repeated observations of the same stable receipt to one send.
    // Only a confirmed receipt may be supplied here; never count a retry request.
    let duplicateFirstSends = 0;
    const byKey = new Map(), receiptOwners = new Map();
    for (const { key, receiptId } of firstSends) {
      if (typeof key !== "string" || !key.trim() || typeof receiptId !== "string" || !receiptId.trim()) throw new TypeError("invalid confirmed receipt");
      const previousOwner = receiptOwners.get(receiptId);
      if (previousOwner !== undefined && previousOwner !== key) throw new TypeError("receipt maps to inconsistent send keys");
      if (previousOwner !== undefined) continue;
      receiptOwners.set(receiptId, key);
      if (byKey.has(key)) duplicateFirstSends++;
      else byKey.set(key, receiptId);
    }
    initialSendAudit = { confirmedReceipts: receiptOwners.size, distinctIntendedSends: byKey.size, duplicateFirstSends };
  }

  return {
    cases: gold.size, missing, unavailable, blocked,
    claimSupport: ratio(supportedClaims, totalClaims),
    expectedDraftCoverage: ratio(drafts, eligible),
    expectedSupportedDraftCoverage: ratio(draftsWithSupportedClaims, eligible),
    fullySupportedDraftCoverage: ratio(fullySupportedDrafts, eligible),
    correctAbstentions: ratio(correctAbstentions, gold.size - eligible),
    unexpectedDrafts,
    contactOrChannelHits: { k: contactTopK, ...ratio(topKHits, contactCases) },
    initialSendAudit,
    caseResults,
  };
}
