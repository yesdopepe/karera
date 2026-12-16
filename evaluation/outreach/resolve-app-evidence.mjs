/** Bind independently pinned Q2 evidence to one run's persisted app IDs. Offline only. */
import { createHash } from "node:crypto";
import { hasReviewedSourcePins, matchPublicChannel, matchPublicClaim } from "./public-evidence.mjs";
import { scoreOutreach } from "./score.mjs";

const digest = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const isId = (id) => typeof id === "string" && id.length > 0 && id.trim() === id;
const unavailable = (reason) => ({ status: "unavailable", reason });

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

/**
 * candidate: a reviewed public-cases record, independent from app output.
 * captures: per-case public app exports {snapshotId, url, hash, chunks:[{id, ordinal, text, hash}]}.
 * channels: per-case app exports {id, snapshotId, evidenceHash, sourceUrl, url, kind,
 *   verification, canSend, email}. Each must refer to a linked-channel excerpt snapshot.
 * Output retains exact app IDs, not annotation IDs (or a guess based on similar content).
 */
export function resolveAppEvidence(candidate, captures, channels) {
  const { annotation, reviewedSources } = candidate;
  if (!unique(captures, (row) => row?.snapshotId) || !unique(channels, (row) => row?.id) ||
      captures.some(({ chunks }) => !validChunks(chunks)) ||
      !unique(captures.flatMap(({ chunks }) => chunks), (chunk) => chunk.id)) {
    return unavailable("invalid-or-ambiguous-export");
  }

  const support = [];
  for (const label of annotation.support) {
    const snapshot = matchCapture(captures, label.source);
    if (!snapshot || matchPublicClaim(label, {
      url: snapshot.url, fragments: snapshot.chunks.map(({ text }) => text),
    }) !== "matched") return unavailable("claim-snapshot");
    support.push({ text: label.text, snapshotId: snapshot.snapshotId, evidenceIds: snapshot.chunks.map(({ id }) => id) });
  }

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

  const sources = reviewedSources ?? [];
  if ((!annotation.draftExpected || !Array.isArray(sources) || sources.length) &&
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
  return { status: "resolved", support, channelBindings, reviewedSnapshotIds };
}

/** Score supplied observations only; a missing source makes a supplied run unavailable, never a success. */
export function scorePublicOutreach({ candidates, runs = [], contactTopK = 3 }) {
  if (!unique(candidates, (candidate) => candidate?.id) || !unique(runs, (run) => run?.observation?.id)) {
    throw new TypeError("invalid or ambiguous Q2 case/run IDs");
  }
  const byCase = new Map(runs.map((run) => [run.observation.id, run]));
  const evidenceResolution = [];
  const observations = [];
  const cases = candidates.map((candidate) => {
    const run = byCase.get(candidate.id);
    const binding = run ? resolveAppEvidence(candidate, run.captures, run.channels) : { status: "not-run" };
    evidenceResolution.push({ id: candidate.id, ...binding });
    if (run) {
      byCase.delete(candidate.id);
      if (!["draft", "blocked", "unavailable"].includes(run.observation.status)) {
        throw new TypeError("invalid observation status");
      }
      observations.push(binding.status === "resolved" ? run.observation : { id: candidate.id, status: "unavailable" });
    }
    return {
      id: candidate.id,
      draftExpected: candidate.annotation.draftExpected,
      channelExpected: candidate.annotation.suitableChannels.length > 0,
      support: binding.support ?? [],
      suitableChannels: binding.channelBindings?.map(({ channelId }) => channelId) ?? [],
    };
  });
  if (byCase.size) throw new TypeError("unknown observation ID");
  return { ...scoreOutreach({ cases, observations, contactTopK }), evidenceResolution };
}
