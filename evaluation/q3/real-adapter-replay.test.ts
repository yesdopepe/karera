import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "vitest";
import { buildReview, type ApplicationDraft } from "../../apps/web/app/account/application-preview/greenhouse/answers";
import { buildLeverFormReview } from "../../apps/web/app/account/application-preview/lever/form-review";
import { makeGreenhouseQuestionReader } from "../../apps/web/server/leads/greenhouse-questions";
import { makeLeverApplicationFormReader } from "../../apps/web/server/leads/lever-form";
import { verifyReplayCheckout, writeFreshReplayReport } from "./replay-provenance.mjs";

type Provider = "greenhouse" | "lever";
type Group = { id: string; label: string };
type Snapshot = { provider: Provider; postingId: string; source: string; state: string;
  sourceSha256: string; groups: Group[] };
type Corpus = { syntheticApprovedFacts: ApplicationDraft; forms: Snapshot[] };

const rawFolder = process.env.KARERA_Q3_REPLAY_DIR;
const revision = process.env.KARERA_Q3_ADAPTER_REVISION;
const output = process.env.KARERA_Q3_REPLAY_OUTPUT;
const canonical = (label: string) => label.normalize("NFC").trim().replace(/\s+/gu, " ");

test.skipIf(!rawFolder)("replays both real adapters from digest-checked public snapshots, without a network call", async () => {
  const repoRoot = new URL("../../", import.meta.url);
  const checkedRevision = verifyReplayCheckout(repoRoot, revision);
  assert.ok(output, "set the path for the aggregate observation JSON");
  const corpora = (["greenhouse", "lever"] as const).map((provider) =>
    JSON.parse(readFileSync(new URL(`real-corpus-${provider}.json`, import.meta.url), "utf8")) as Corpus);
  const observations = [];
  for (const { forms, syntheticApprovedFacts } of corpora) {
    for (const { provider, postingId, source, sourceSha256, groups: gold, state } of forms) {
      const identity = { provider, postingId };
      if (state !== "observed") continue;
      assert.match(postingId, /^(?:[1-9][0-9]{0,17}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/u);
      let raw: Buffer;
      try {
        raw = readFileSync(join(resolve(rawFolder!), `${provider}-${postingId}.${provider === "lever" ? "html" : "json"}`));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        observations.push({ ...identity, state: "snapshot-missing" });
        continue;
      }
      const digest = createHash("sha256").update(raw).digest("hex");
      if (digest !== sourceSha256) {
        observations.push({ ...identity, state: "source-drift", sourceSha256: digest });
        continue;
      }
      let reads = 0;
      const fetcher: typeof fetch = async (url, init) => {
        assert.equal(url, source);
        assert.equal(init?.method, "GET");
        assert.equal(init?.body, undefined);
        assert.equal(init?.redirect, "error");
        assert.equal(++reads, 1);
        return new Response(new Uint8Array(raw), { headers: { "content-type": provider === "lever" ? "text/html" : "application/json" } });
      };
      const result = provider === "greenhouse"
        ? await makeGreenhouseQuestionReader(fetcher)(postingId)
        : await makeLeverApplicationFormReader(fetcher)(new URL(source).pathname.split("/")[1], postingId);
      assert.equal(reads, 1);
      if (result.status !== "ready") {
        observations.push({ ...identity, state: "adapter-unavailable", sourceSha256: digest });
        continue;
      }
      const rows = provider === "greenhouse"
        ? buildReview(result.questions as Parameters<typeof buildReview>[0], syntheticApprovedFacts).answers
          .map((q) => ({ id: q.id, label: q.label, requiredness: q.requirementUnverified ? "unknown" : q.required ? "required" : "optional",
            value: q.state === "ready" ? q.value : null }))
        : buildLeverFormReview(result.questions as Parameters<typeof buildLeverFormReview>[0], syntheticApprovedFacts).answers
          .map((q) => ({ id: q.id, label: q.label, requiredness: q.requiredness === "unverified" ? "unknown" : q.requiredness, value: q.value }));
      const assigned = new Set<string>();
      for (const row of rows) {
        // Never pair by expected value or requiredness. Greenhouse core has a
        // shared source ordinal. Lever uses a unique exact visible label.
        const directId = provider === "greenhouse" ? /^question-([0-9]+)$/.exec(row.id)?.[1] : undefined;
        const matches = gold.filter((g) => directId ? g.id === "q" + directId : canonical(g.label) === canonical(row.label));
        if (matches.length === 1 && !assigned.has(matches[0].id)) {
          row.id = matches[0].id;
          assigned.add(row.id);
        }
      }
      observations.push({ ...identity, state: "replayed", sourceSha256: digest, groups: rows });
    }
  }
  assert.equal(observations.length, 15);
  assert.equal(verifyReplayCheckout(repoRoot, revision), checkedRevision, "checkout changed during replay");
  writeFreshReplayReport(output, { version: 1, kind: "read-only-adapter-observations", revision: checkedRevision,
    liveWrites: 0, applicationsSubmitted: 0, forms: observations });
});
