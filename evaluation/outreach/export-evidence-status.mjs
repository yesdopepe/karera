#!/usr/bin/env node
/** Summarize the committed Q2 evidence only. No observations are created or scored here. */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

const fixtureScope = "Synthetic HTML, one company, two templates, one shared careers URL. Not Q2 acceptance.";
const sha256 = (raw) => createHash("sha256").update(raw).digest("hex");
const only = (item, keys) => item && Object.keys(item).sort().join(",") === keys;
const nonnegative = (n) => Number.isSafeInteger(n) && n >= 0;
function needs(ok, message) {
  if (!ok) throw new TypeError(message);
}

function countsOnly(metric, denominator) {
  const { numerator } = metric ?? {};
  needs(nonnegative(numerator) && numerator <= denominator && metric.denominator === denominator &&
    metric.rate === numerator / denominator, "inconsistent synthetic metric");
  return { numerator, denominator };
}

export function buildEvidenceStatus(fixtureBytes, candidateFiles) {
  const fixture = JSON.parse(fixtureBytes);
  const positive = fixture.positives;
  needs(fixture.scope === fixtureScope && positive?.initialSendAudit === null &&
    fixture.liveDeliveryAndStopLatency === null && positive.cases === 2 &&
    positive.contactOrChannelHits?.k === 1, "expected the narrow synthetic ikas report only");

  const candidates = [];
  for (const [name, bytes] of [...candidateFiles].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    const { id, observation, annotation } = JSON.parse(bytes);
    needs(typeof id === "string" && /^[a-z][a-z0-9-]{1,80}$/u.test(id) && name === id + ".json" &&
      observation === null, "candidate inputs must be annotation-only; never copy observations into them");
    const { company, draftExpected, suitableChannels } = annotation ?? {};
    needs(typeof company === "string" && company.trim() && typeof draftExpected === "boolean" &&
      Array.isArray(suitableChannels) && suitableChannels.length === Number(draftExpected),
    "expected only draft+handoff briefs or evidence-limited controls");
    for (const label of suitableChannels) {
      const url = typeof label?.url === "string" ? URL.parse(label.url) : null;
      needs(only(label, "id,reason,source,url,verification") && label.verification === "linked-from-official-site" &&
        url?.protocol === "https:" && !url.username && !url.password,
      "candidate channels must be browse-only public links, not recipients");
    }
    candidates.push({ id, company, draftExpected, sha256: sha256(bytes) });
  }
  const count = candidates.length;
  const draftEligible = candidates.filter(({ draftExpected }) => draftExpected).length;
  needs(count === 12 && draftEligible === 10 && new Set(candidates.map(({ id }) => id)).size === count &&
    new Set(candidates.map(({ company }) => company)).size === count, "expected the 12-case candidate set");

  return {
    schema: "karera-q2-evidence-status/v1",
    scope: "Offline readiness only. Fixture regression counts and public annotation counts are not product scores.",
    syntheticRegression: {
      source: "offline-preflight.json",
      sha256: sha256(fixtureBytes),
      scope: fixtureScope,
      supportedCompanyClaims: countsOnly(positive.claimSupport, 2),
      fullySupportedDrafts: countsOnly(positive.fullySupportedDraftCoverage, 2),
      browseOnlyLinkMatches: { k: 1, ...countsOnly(positive.contactOrChannelHits, 2) },
    },
    publicCandidateAnnotations: {
      status: "not-frozen",
      cases: count,
      draftEligible,
      evidenceLimitedControls: count - draftEligible,
      browseOnlyLabels: draftEligible,
      observedAppRuns: 0,
      absentAppRuns: count,
      candidateFiles: candidates.map(({ id, sha256 }) => ({ id, sha256 })),
    },
    // Null is unmeasured, never zero success, a candidate attribute, or a fixture result.
    measuredOutcomes: {
      companyClaimSupport: null,
      browseOnlyHandoffHits: null,
      verifiedContactHits: null,
      realFirstSendDeduplication: null,
      replyOrBounceStopLatency: null,
    },
  };
}

export function evidenceStatus() {
  const directory = new URL("./public-cases/", import.meta.url);
  const files = readdirSync(directory).filter((name) => name.endsWith(".json"))
    .map((name) => [name, readFileSync(new URL(name, directory))]);
  const fixture = readFileSync(new URL("./offline-preflight.json", import.meta.url));
  return JSON.stringify(buildEvidenceStatus(fixture, files), null, 2) + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [flag, ...extra] = process.argv.slice(2);
    needs(!extra.length && ["--stdout", "--check"].includes(flag),
      "usage: node evaluation/outreach/export-evidence-status.mjs --stdout|--check");
    const payload = evidenceStatus();
    if (flag === "--stdout") process.stdout.write(payload);
    else {
      const frozen = readFileSync(new URL("./evidence-status.v1.json", import.meta.url), "utf8");
      needs(frozen === payload, "evidence status differs; review fixture and annotation changes before regenerating");
      console.log("Verified evidence-status.v1.json");
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
