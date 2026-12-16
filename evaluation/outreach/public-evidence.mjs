import { createHash } from "node:crypto";

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");

// Input is an independently extracted, ordered excerpt snapshot, never a draft.
// Match every fragment and its source. A stale/partial capture cannot be scored
// as evidence against a different version of the page.
export function matchPublicClaim(label, capture) {
  const fragments = capture?.fragments;
  if (capture?.url !== label.source.url || !Array.isArray(fragments) || !fragments.length ||
      fragments.length !== label.evidenceSha256.length ||
      !fragments.every((text, i) => typeof text === "string" && sha256(text) === label.evidenceSha256[i]) ||
      sha256(fragments.join("\n")) !== label.source.snapshotSha256) return "unavailable";
  return "matched";
}

// Link text alone, a coincidentally similar host or a matching ID is insufficient.
export function matchPublicChannel(label, capture) {
  if (capture?.url !== label.source.url || typeof capture.linkText !== "string" ||
      capture.destination !== label.url || label.verification !== "linked-from-official-site" ||
      sha256(capture.linkText + "\n" + capture.destination) !== label.source.snapshotSha256) return "unavailable";
  return "matched";
}

// A nested q2-gold annotation alone is insufficient for a negative control.
// Validate the reviewed source/excerpts from the complete candidate pack, not a
// substitute inferred from the app's captured response or a blocked status.
export function hasReviewedSourcePins(reviewedSources) {
  if (!Array.isArray(reviewedSources) || !reviewedSources.length) return false;
  const pins = new Set();
  return reviewedSources.every((item) => {
    const { source, excerpts } = item ?? {};
    if (typeof source?.url !== "string" || !URL.canParse(source.url) ||
        typeof source.capturedAt !== "string" || !Number.isFinite(Date.parse(source.capturedAt)) ||
        !Array.isArray(excerpts) || !excerpts.length ||
        !excerpts.every((fragment) => typeof fragment === "string" && fragment.trim()) ||
        source.snapshotSha256 !== sha256(excerpts.join("\n"))) return false;
    const url = new URL(source.url);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const pin = source.url + "\n" + source.snapshotSha256;
    if (pins.has(pin)) return false;
    pins.add(pin);
    return true;
  });
}
