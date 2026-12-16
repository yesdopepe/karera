import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const sha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const deploymentId = value => typeof value === "string" && /^dpl_[A-Za-z0-9]+$/.test(value);
const statuses = ["pass", "fail", "not-run"];
const fields = (value, names) => value !== null && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
const result = (value) => fields(value, ["revision", "status"])
  && sha(value.revision) && statuses.includes(value.status);
const build = value => fields(value, ["revision", "status", "target", "id"])
  && sha(value.revision) && ["ready", "pending", "failed", "quota-blocked"].includes(value.status)
  && ["preview", "production", "custom", null].includes(value.target)
  && (deploymentId(value.id) || (value.id === null && value.status !== "ready"));
const session = value => fields(value, ["revision", "status", "id", "stableAliasConfirmed", "syntheticAccount"])
  && sha(value.revision) && statuses.includes(value.status) && deploymentId(value.id)
  && typeof value.stableAliasConfirmed === "boolean" && typeof value.syntheticAccount === "boolean";

function pinResult(value, revision) {
  if (value === null) return "not-run";
  return value.revision === revision ? value.status : "different-revision";
}

// Classifies manually observed evidence; does not verify a CI run, hosting or a metric.
export function rehearsalCheck(record, reviewedRevision) {
  if (!sha(reviewedRevision) || !fields(record, [
    "revision", "mainCi", "previewBuild", "previewSession", "offlineReplay", "reviewOnly",
  ]) || !sha(record.revision) || record.revision !== reviewedRevision
    || (record.mainCi !== null && !result(record.mainCi))
    || (record.previewBuild !== null && !build(record.previewBuild))
    || (record.previewSession !== null && !session(record.previewSession))
    || (record.offlineReplay !== null && !result(record.offlineReplay))
    || typeof record.reviewOnly !== "boolean") return { error: "invalid-or-mismatched-record" };

  const mainCi = pinResult(record.mainCi, reviewedRevision);
  const offlineReplay = pinResult(record.offlineReplay, reviewedRevision);
  const deployed = record.previewBuild;
  const previewBuild = deployed === null ? "not-run"
    : deployed.revision !== reviewedRevision ? "different-revision"
    : deployed.target !== "preview" ? "wrong-target"
    : deployed.status;

  const observed = record.previewSession;
  let previewSession = pinResult(observed, reviewedRevision);
  if (previewSession === "pass" && (previewBuild !== "ready" || observed.id !== deployed.id
    || !observed.stableAliasConfirmed || !observed.syntheticAccount)) previewSession = "unconfirmed";

  const mode = !record.reviewOnly ? "hold"
    : mainCi === "pass" && previewBuild === "ready" && previewSession === "pass" ? "protected-preview"
    : offlineReplay === "pass" ? "offline-replay-only" : "hold";
  return { revision: reviewedRevision, mode, mainCi, previewBuild, previewSession, offlineReplay, reviewOnly: record.reviewOnly };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  let outcome = { error: "invalid-or-mismatched-record" };
  try {
    if (process.argv.length === 4 && sha(process.argv[3])) {
      outcome = rehearsalCheck(JSON.parse(await readFile(process.argv[2], "utf8")), process.argv[3]);
    }
  } catch {
    // Never echo raw evidence, paths or parser errors.
  }
  console.log(JSON.stringify(outcome));
  process.exitCode = outcome.error ? 2 : outcome.mode === "hold" ? 1 : 0;
}
