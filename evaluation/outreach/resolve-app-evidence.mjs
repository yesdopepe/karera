/** Bind independently pinned Q2 evidence to one run's persisted app IDs. Offline only. */
import { createHash } from "node:crypto";
import { hasReviewedSourcePins, matchPublicChannel, matchPublicClaim } from "./public-evidence.mjs";
import { matchesCompanyClaim, scoreOutreach } from "./score.mjs";

const digest = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const isId = (id) => typeof id === "string" && id.length > 0 && id.trim() === id;
const unavailable = (reason) => ({ status: "unavailable", reason });
const ratio = (numerator, denominator) => ({ numerator, denominator, rate: denominator ? numerator / denominator : null });

function unique(items, getId) {
  if (!Array.isArray(items)) return false;
  const ids = items.map(getId);
  return ids.every(isId) && new Set(ids).size === ids.length;
}

function validChunks(chunks) {
  return unique(chunks, (chunk) => chunk?.id) && chunks.length > 0 &&
    chunks.every((chunk, i) => chunk.ordinal === i && typeof chunk.text === "string" &&
      chunk.hash === digest(chunk.text));
}

function matchCapture(captures, label) {
  const matches = captures.filter(({ url, hash }) => url === label.url && hash === label.snapshotSha256);
  return matches.length === 1 ? matches[0] : undefined;
}

function bindClaims(annotation, captures) {
  const support = [];
  for (const label of annotation.support) {
    const snapshot = matchCapture(captures, label.source);
    if (!snapshot || matchPublicClaim(label, {
      url: snapshot.url, fragments: snapshot.chunks.map(({ text }) => text),
    }) !== "matched") return unavailable("claim-snapshot");
    support.push({ text: label.text, snapshotId: snapshot.snapshotId, evidenceIds: snapshot.chunks.map(({ id }) => id) });
  }
  return { status: "resolved", support };
}

function bindChannels(annotation, captures, channels) {
  const channelBindings = [];
  for (const label of annotation.suitableChannels) {
    const snapshot = matchCapture(captures, label.source);
    if (!snapshot || snapshot.chunks.length !== 2 || matchPublicChannel(label, {
      url: snapshot.url, linkText: snapshot.chunks[0].text, destination: snapshot.chunks[1].text,
    }) !== "matched") return unavailable("channel-snapshot");
    const matchedChannels = channels.filter((channel) => channel.snapshotId === snapshot.snapshotId &&
      channel.evidenceHash === snapshot.hash && channel.sourceUrl === snapshot.url && channel.url === label.url &&
      channel.kind === "careers-page" && channel.verification === "linked-from-official-site" &&
      channel.canSend === false && channel.email === null);
    if (matchedChannels.length !== 1) return unavailable("channel-record");
    channelBindings.push({
      annotationId: label.id,
      channelId: matchedChannels[0].id,
      snapshotId: snapshot.snapshotId,
      evidenceIds: snapshot.chunks.map(({ id }) => id),
    });
  }
  return { status: "resolved", channelBindings };
}

function bindReviewedSources(candidate, captures) {
  const sources = candidate.reviewedSources ?? [];
  if ((!candidate.annotation.draftExpected || !Array.isArray(sources) || sources.length) &&
      !hasReviewedSourcePins(sources)) return unavailable("control-snapshot");
  const reviewedSnapshotIds = [];
  for (const { source, excerpts } of sources) {
    const snapshot = matchCapture(captures, source);
    const fragments = snapshot?.chunks.map(({ text }) => text);
    if (!fragments || fragments.length !== excerpts.length ||
        fragments.some((text, i) => text !== excerpts[i]) || digest(fragments.join("\n")) !== source.snapshotSha256) {
      return unavailable("control-snapshot");
    }
    reviewedSnapshotIds.push(snapshot.snapshotId);
  }
  return { status: "resolved", reviewedSnapshotIds };
}

function bindDimensions(candidate, captures, channels) {
  const invalid = unavailable("invalid-or-ambiguous-export");
  const invalidCaptures = !unique(captures, (row) => row?.snapshotId) ||
    captures.some(({ chunks }) => !validChunks(chunks)) ||
    !unique(captures.flatMap(({ chunks }) => chunks), (chunk) => chunk.id);
  if (invalidCaptures) return { claims: invalid, channels: invalid, reviewed: invalid };
  return {
    claims: bindClaims(candidate.annotation, captures),
    channels: unique(channels, (row) => row?.id) ? bindChannels(candidate.annotation, captures, channels) : invalid,
    reviewed: bindReviewedSources(candidate, captures),
  };
}

function joinBindings({ claims, channels, reviewed }) {
  // Preserve the original, deliberately conservative joint score and reason order.
  if (channels.reason === "invalid-or-ambiguous-export") return channels;
  if (claims.status !== "resolved") return claims;
  if (channels.status !== "resolved") return channels;
  if (reviewed.status !== "resolved") return reviewed;
  return { status: "resolved", support: claims.support, channelBindings: channels.channelBindings,
    reviewedSnapshotIds: reviewed.reviewedSnapshotIds };
}

/**
 * candidate: a reviewed public-cases record, independent from app output.
 * captures: per-case public app exports {snapshotId, url, hash, chunks:[{id, ordinal, text, hash}]}.
 * channels: per-case app exports {id, snapshotId, evidenceHash, sourceUrl, url, kind,
 *   verification, canSend, email}. Each must refer to a linked-channel excerpt snapshot.
 * Output retains exact app IDs, not annotation IDs (or a guess based on similar content).
 */
export function resolveAppEvidence(candidate, captures, channels) {
  return joinBindings(bindDimensions(candidate, captures, channels));
}

function auditCase(candidate, observation, binding, k) {
  const status = observation?.status ?? "missing";
  const claims = observation?.claims === undefined ? [] : observation.claims;
  const rankedChannels = observation?.channelIds ?? [];
  if (!Array.isArray(claims) || (status === "draft" && !Array.isArray(observation.claims)) ||
      (status !== "draft" && claims.length) || !Array.isArray(rankedChannels)) {
    throw new TypeError("invalid Q2 observation claims or channels");
  }
  const emitted = claims.filter((claim) => claim?.kind === "company");
  for (const claim of emitted) {
    if (typeof claim.text !== "string" || !Array.isArray(claim.evidenceIds)) throw new TypeError("invalid company claim");
  }
  const observed = status === "draft" || status === "blocked";
  const claimProblem = binding?.claims?.reason ?? binding?.reviewed?.reason;
  const claimsJudged = observed && !claimProblem;
  const supported = claimsJudged ? emitted.filter((claim) => matchesCompanyClaim(binding.claims.support, claim)).length : 0;
  const channelExpected = candidate.annotation.suitableChannels.length > 0;
  const channelProblem = binding?.channels?.reason;
  const channelScored = observed && channelExpected && !channelProblem;
  const ranked = channelScored ? [...new Set(rankedChannels)].slice(0, k) : [];
  return {
    id: candidate.id,
    observedStatus: status,
    companyClaims: {
      emitted: emitted.length,
      supported,
      unsupported: claimsJudged ? emitted.length - supported : 0,
      unscorable: claimsJudged ? 0 : emitted.length,
      status: !observed ? status : claimProblem ?? "scored",
    },
    browseOnlyChannel: {
      status: !channelExpected ? "not-expected" : !observed ? status : channelProblem ?? "scored",
      hit: channelScored && binding.channels.channelBindings.some(({ channelId }) => ranked.includes(channelId)),
    },
  };
}

function summarizeAudit(caseResults, k) {
  const companyClaims = { emitted: 0, supported: 0, unsupported: 0, unscorable: 0 };
  const channel = { eligible: 0, observedWithBoundEvidence: 0, missing: 0, unavailable: 0, hits: 0 };
  for (const row of caseResults) {
    for (const field of Object.keys(companyClaims)) companyClaims[field] += row.companyClaims[field];
    const { status, hit } = row.browseOnlyChannel;
    if (status === "not-expected") continue;
    channel.eligible++;
    if (status === "scored") channel.observedWithBoundEvidence++;
    else if (status === "missing") channel.missing++;
    else channel.unavailable++;
    if (hit) channel.hits++;
  }
  return {
    companyClaims: {
      ...companyClaims,
      supportAmongJudged: ratio(companyClaims.supported, companyClaims.supported + companyClaims.unsupported),
      verifiedAmongEmitted: ratio(companyClaims.supported, companyClaims.emitted),
    },
    browseOnlyHandoffs: {
      k, ...channel, hitRateAmongEligible: ratio(channel.hits, channel.eligible),
    },
    verifiedContacts: null,
    caseResults,
  };
}

/** Score supplied observations only; preserve joint metrics beside an independent dimension audit. */
export function scorePublicOutreach({ candidates, runs = [], contactTopK = 3 }) {
  if (!Number.isSafeInteger(contactTopK) || contactTopK < 1) throw new TypeError("contactTopK must be a positive integer");
  if (!unique(candidates, (candidate) => candidate?.id) || !unique(runs, (run) => run?.observation?.id)) {
    throw new TypeError("invalid or ambiguous Q2 case/run IDs");
  }
  const byCase = new Map(runs.map((run) => [run.observation.id, run]));
  const evidenceResolution = [];
  const observations = [];
  const caseAudit = [];
  const cases = candidates.map((candidate) => {
    const run = byCase.get(candidate.id);
    const dimensions = run ? bindDimensions(candidate, run.captures, run.channels) : null;
    const binding = dimensions ? joinBindings(dimensions) : { status: "not-run" };
    evidenceResolution.push({ id: candidate.id, ...binding });
    if (run) {
      byCase.delete(candidate.id);
      if (!["draft", "blocked", "unavailable"].includes(run.observation.status)) {
        throw new TypeError("invalid observation status");
      }
      observations.push(binding.status === "resolved" ? run.observation : { id: candidate.id, status: "unavailable" });
    }
    caseAudit.push(auditCase(candidate, run?.observation, dimensions, contactTopK));
    return {
      id: candidate.id,
      draftExpected: candidate.annotation.draftExpected,
      channelExpected: candidate.annotation.suitableChannels.length > 0,
      support: binding.support ?? [],
      suitableChannels: binding.channelBindings?.map(({ channelId }) => channelId) ?? [],
    };
  });
  if (byCase.size) throw new TypeError("unknown observation ID");
  return { ...scoreOutreach({ cases, observations, contactTopK }), evidenceResolution,
    dimensionAudit: summarizeAudit(caseAudit, contactTopK) };
}
