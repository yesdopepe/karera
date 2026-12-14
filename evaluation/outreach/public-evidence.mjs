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
