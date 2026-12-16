import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { hasReviewedSourcePins, matchPublicClaim, matchPublicChannel } from "./public-evidence.mjs";
import { scoreOutreach } from "./score.mjs";
import { resolveAppEvidence, scorePublicOutreach } from "./resolve-app-evidence.mjs";
import { ikasGold, sourceLabels } from "./ikas-gold.mjs";
import { buildEvidenceStatus, evidenceStatus } from "./export-evidence-status.mjs";

const first = ikasGold[0];
const valid = { kind: "company", text: first.support[0].text, evidenceIds: [sourceLabels["api-docs"].id] };
const result = (overrides = {}) => [{ id: first.id, status: "draft", claims: [valid], ...overrides }];

test("support requires an independently accepted statement and the right source", () => {
  const noEvidence = { ...valid, evidenceIds: [] };
  const wrong = { ...valid, evidenceIds: [sourceLabels["theme-docs"].id] };
  const hiring = { ...valid, text: "ikas has hired a new platform engineer." };
  const out = scoreOutreach({ cases: ikasGold, observations: result({ claims: [valid, noEvidence, wrong, hiring] }) });
  assert.deepEqual(out.claimSupport, { numerator: 1, denominator: 4, rate: 0.25 });
});

test("abstention, missing and unavailable cases cannot inflate coverage", () => {
  const emptyDraft = scoreOutreach({ cases: ikasGold, observations: result({ claims: [] }) });
  assert.deepEqual(emptyDraft.claimSupport, { numerator: 0, denominator: 0, rate: null });
  assert.deepEqual(emptyDraft.expectedSupportedDraftCoverage, { numerator: 0, denominator: 2, rate: 0 });
  const out = scoreOutreach({
    cases: ikasGold,
    observations: [
      ...result(),
      { id: ikasGold[1].id, status: "unavailable" },
    ],
  });
  assert.equal(out.unavailable, 1);
  assert.equal(out.missing, 1);
  assert.equal(out.expectedDraftCoverage.rate, 0.5);
  assert.equal(out.expectedSupportedDraftCoverage.rate, 0.5);
  assert.equal(out.initialSendAudit, null);
});

test("channel hits use independent gold, deduplicate rankings, and retain missing eligible cases", () => {
  const cases = ikasGold.map((item, index) => ({ ...item, suitableChannels: index === 2 ? [] : ["official-careers"] }));
  const obs = result({ channelIds: ["wrong", "wrong", "official-careers"] });
  assert.deepEqual(scoreOutreach({ cases, observations: obs, contactTopK: 2 }).contactOrChannelHits,
    { k: 2, numerator: 1, denominator: 2, rate: 0.5 });
  assert.equal(scoreOutreach({ cases, observations: obs, contactTopK: 1 }).contactOrChannelHits.numerator, 0);
});

test("repeated logging of a single receipt is distinct from a second confirmed first send", () => {
  const receipt = { key: "same-intended-message", receiptId: "synthetic-receipt-1" };
  const obs = { cases: ikasGold, observations: result() };
  assert.equal(scoreOutreach({ ...obs, firstSends: null }).initialSendAudit, null);
  assert.equal(scoreOutreach({ ...obs, firstSends: [receipt, receipt] }).initialSendAudit.duplicateFirstSends, 0);
  const audit = scoreOutreach({ ...obs, firstSends: [receipt, { ...receipt, receiptId: "synthetic-receipt-2" }] }).initialSendAudit;
  assert.deepEqual(audit, { confirmedReceipts: 2, distinctIntendedSends: 1, duplicateFirstSends: 1 });
  assert.throws(() => scoreOutreach({ ...obs, firstSends: [receipt, { ...receipt, key: "other" }] }), /inconsistent/);
});

test("unknown or repeated observation IDs fail closed", () => {
  assert.throws(() => scoreOutreach({ cases: ikasGold, observations: result({ id: "outside-fixture" }) }), /unknown/);
  assert.throws(() => scoreOutreach({ cases: ikasGold, observations: [...result(), ...result()] }), /duplicate/);
});

test("partial support is not full support; empty drafts never qualify", () => {
  const cases = [first];
  const mixed = scoreOutreach({ cases, observations: result({ claims: [valid, { ...valid, evidenceIds: [] }] }) });
  assert.equal(mixed.expectedSupportedDraftCoverage.rate, 1);
  assert.equal(mixed.fullySupportedDraftCoverage.rate, 0);
  assert.equal(mixed.correctAbstentions.rate, null);
  assert.equal(scoreOutreach({ cases, observations: result({ claims: [] }) }).fullySupportedDraftCoverage.rate, 0);
  assert.equal(scoreOutreach({ cases, observations: result() }).fullySupportedDraftCoverage.rate, 1);
});

test("only explicit blocks count as correct abstentions, not outages or missing observations", () => {
  const cases = ["block", "outage", "missing", "draft"].map((id) => ({ ...ikasGold[2], id }));
  const out = scoreOutreach({ cases, observations: [
    { id: "block", status: "blocked" },
    { id: "outage", status: "unavailable" },
    { id: "draft", status: "draft", claims: [valid] },
  ] });
  assert.deepEqual(out.correctAbstentions, { numerator: 1, denominator: 4, rate: 0.25 });
  assert.equal(out.unexpectedDrafts, 1);
  assert.throws(() => scoreOutreach({ cases, observations: [
    { id: "block", status: "blocked", claims: [valid] },
  ] }), /non-drafts/);
  assert.equal(out.claimSupport.rate, 0);
  assert.equal(out.fullySupportedDraftCoverage.rate, null);
});

test("Cloudflare annotation pins every official excerpt and the browse-only handoff, not a run", () => {
  const path = new URL("./public-cases/cloudflare-platform-engineering.json", import.meta.url);
  const { annotation, excerpts, observation, unknowns } = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(observation, null);
  assert.ok(unknowns.length);
  assert.equal(annotation.support.length, 1);
  assert.equal(annotation.suitableChannels.length, 1);
  const [claim] = annotation.support;
  const [channel] = annotation.suitableChannels;
  assert.equal(claim.text, "Cloudflare documents Workers as a serverless platform for deploying applications across its global network.");
  assert.ok(annotation.rejectedClaims.length && !annotation.rejectedClaims.includes(claim.text));
  const docs = { url: "https://developers.cloudflare.com/workers/", fragments: excerpts.claim };
  const link = { url: "https://www.cloudflare.com/about-overview/", linkText: excerpts.channel[0], destination: excerpts.channel[1] };
  assert.equal(link.destination, "https://www.cloudflare.com/careers/");
  assert.equal(matchPublicClaim(claim, docs), "matched");
  assert.equal(matchPublicChannel(channel, link), "matched");
  for (const capture of [null, { ...docs, url: link.url }, { ...docs, fragments: docs.fragments.slice(1) },
    { ...docs, fragments: [...docs.fragments].reverse() }, { ...docs, fragments: [...docs.fragments, "Withdrawn."] }]) {
    assert.equal(matchPublicClaim(claim, capture), "unavailable");
  }
  for (const capture of [null, { ...link, linkText: "Support" }, { ...link, url: docs.url },
    { ...link, destination: "https://www.cloudflare.com/careers/other/" }]) {
    assert.equal(matchPublicChannel(channel, capture), "unavailable");
  }
});

test("GitLab annotation distinguishes documented examples, a browse-only channel and no observation", () => {
  const path = new URL("./public-cases/gitlab-build-infrastructure.json", import.meta.url);
  const { id, annotation, excerpts, observation, unknowns } = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(id, "gitlab-build-infrastructure");
  assert.equal(observation, null);
  assert.ok(unknowns.includes("Recruiter or mailbox"));
  assert.equal(annotation.support.length, 1);
  assert.equal(annotation.suitableChannels.length, 1);
  const [claim] = annotation.support;
  const [channel] = annotation.suitableChannels;
  assert.equal(claim.text,
    "GitLab documents pipeline stages as defining execution order, with build, test and deploy as examples.");
  assert.ok(annotation.rejectedClaims.includes("GitLab requires build, test and deploy stages in every pipeline."));
  assert.ok(!annotation.rejectedClaims.includes(claim.text));
  const docs = { url: "https://docs.gitlab.com/ci/", fragments: excerpts.claim };
  const link = { url: "https://about.gitlab.com/company/", linkText: excerpts.channel[0], destination: excerpts.channel[1] };
  assert.equal(link.destination, "https://about.gitlab.com/jobs/");
  assert.deepEqual([matchPublicClaim(claim, docs), matchPublicChannel(channel, link)], ["matched", "matched"]);
  for (const capture of [null, { ...docs, url: link.url }, { ...docs, fragments: docs.fragments.slice(1) },
    { ...docs, fragments: [...docs.fragments].reverse() }, { ...docs, fragments: [docs.fragments[0], "Every pipeline must use all three stages."] }]) {
    assert.equal(matchPublicClaim(claim, capture), "unavailable");
  }
  for (const capture of [null, { ...link, linkText: "Support portal" }, { ...link, url: docs.url },
    { ...link, destination: "https://about.gitlab.com/jobs/elsewhere/" }]) {
    assert.equal(matchPublicChannel(channel, capture), "unavailable");
  }
});

test("Docker and Elastic pin public evidence and browse-only channels without observations", () => {
  for (const id of ["docker-container-tooling", "elastic-search-infrastructure"]) {
    const path = new URL(`./public-cases/${id}.json`, import.meta.url);
    const item = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(item.id, id);
    assert.equal(item.observation, null);
    assert.equal(item.annotation.draftExpected, true);
    assert.equal(item.annotation.support.length, 1);
    assert.equal(item.annotation.suitableChannels.length, 1);
    const [claim] = item.annotation.support;
    const [channel] = item.annotation.suitableChannels;
    const docs = { url: claim.source.url, fragments: item.excerpts.claim };
    const link = { url: channel.source.url, linkText: item.excerpts.channel[0], destination: item.excerpts.channel[1] };
    assert.equal(matchPublicClaim(claim, docs), "matched");
    assert.equal(matchPublicClaim(claim, { ...docs, fragments: docs.fragments.slice(1) }), "unavailable");
    assert.equal(matchPublicChannel(channel, link), "matched");
    assert.equal(matchPublicChannel(channel, { ...link, linkText: "Submit a résumé" }), "unavailable");
    assert.ok(item.annotation.rejectedClaims.length > 0);
    assert.equal(item.annotation.rejectedClaims.includes(claim.text), false);
  }
});

test("Stripe vacancy-only gold requires abstention without recording an observation", () => {
  const item = JSON.parse(readFileSync(new URL("./public-cases/stripe-payments-vacancy-only.json", import.meta.url), "utf8"));
  assert.equal(item.id, "stripe-payments-vacancy-only");
  assert.equal(item.observation, null);
  assert.equal(item.annotation.draftExpected, false);
  assert.deepEqual(item.annotation.support, []);
  assert.deepEqual(item.annotation.suitableChannels, []);
  assert.ok(item.annotation.rejectedClaims.length > 0);
  assert.ok(item.brief.includes("Evidence-limited control"));
  assert.equal(item.reviewedSources.length, 1);
  const [{ source, excerpts }] = item.reviewedSources;
  assert.equal(source.url, "https://docs.stripe.com/payments/payment-intents");
  assert.equal(createHash("sha256").update(excerpts.join("\n"), "utf8").digest("hex"), source.snapshotSha256);
});

test("the twelve public annotation candidates are distinct, pinned and not app observations", () => {
  const directory = new URL("./public-cases/", import.meta.url);
  const files = readdirSync(directory).filter((name) => name.endsWith(".json")).sort();
  assert.equal(files.length, 12);
  const companies = new Set();
  const channelIds = new Set();
  const controls = [];
  for (const file of files) {
    const { id, annotation, excerpts, reviewedSources, unknowns, observation } =
      JSON.parse(readFileSync(new URL(file, directory), "utf8"));
    assert.equal(file, `${id}.json`);
    assert.equal(observation, null);
    assert.ok(!companies.has(annotation.company), `duplicate company in ${id}`);
    companies.add(annotation.company);
    assert.ok(unknowns.length && annotation.rejectedClaims.length);
    if (!annotation.draftExpected) {
      controls.push(id);
      assert.deepEqual(annotation.support, []);
      assert.deepEqual(annotation.suitableChannels, []);
      assert.deepEqual(excerpts, { claim: [], channel: [] });
      assert.ok(hasReviewedSourcePins(reviewedSources), `missing or invalid control pins in ${id}`);
      continue;
    }
    assert.equal(annotation.support.length, 1);
    assert.equal(annotation.suitableChannels.length, 1);
    const [claim] = annotation.support;
    const [channel] = annotation.suitableChannels;
    assert.notEqual(claim.text, "");
    assert.ok(!annotation.rejectedClaims.includes(claim.text));
    assert.equal(new URL(claim.source.url).protocol, "https:");
    assert.equal(new URL(channel.source.url).protocol, "https:");
    const destination = new URL(channel.url);
    assert.equal(destination.protocol, "https:");
    assert.equal(destination.username, "");
    assert.equal(destination.password, "");
    assert.ok(!channelIds.has(channel.id), `duplicate channel in ${id}`);
    channelIds.add(channel.id);
    const docs = { url: claim.source.url, fragments: excerpts.claim };
    const link = { url: channel.source.url, linkText: excerpts.channel[0], destination: excerpts.channel[1] };
    assert.equal(matchPublicClaim(claim, docs), "matched", id);
    assert.equal(matchPublicClaim(claim, { ...docs, fragments: [...docs.fragments, "Unreviewed detail."] }), "unavailable", id);
    assert.equal(matchPublicChannel(channel, link), "matched", id);
    assert.equal(matchPublicChannel(channel, { ...link, destination: `${link.destination}unreviewed` }), "unavailable", id);
  }
  assert.equal(channelIds.size, 10);
  assert.deepEqual(controls, ["dropbox-recruiter-contact-only", "stripe-payments-vacancy-only"]);
});

const folder = new URL("./public-cases/", import.meta.url);
const candidates = readdirSync(folder).filter((name) => name.endsWith(".json")).sort()
  .map((name) => JSON.parse(readFileSync(new URL(name, folder), "utf8")));
const digest = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const canonical = candidates.find(({ id }) => id === "canonical-ubuntu-core");
const stripe = candidates.find(({ id }) => id === "stripe-payments-vacancy-only");

// Always synthetic. Use independent fixtures to generate run-local opaque IDs;
// no observation or timestamp below is an app run.
function syntheticExports(candidate) {
  const { id, annotation, excerpts, reviewedSources } = candidate;
  const captures = [];
  const channels = [];
  const snapshot = (tag, source, fragments) => {
    const item = {
      snapshotId: `fixture:${id}:snapshot:${tag}`, url: source.url, hash: digest(fragments.join("\n")),
      chunks: fragments.map((text, ordinal) => ({
        id: `fixture:${id}:chunk:${tag}:${ordinal}`, ordinal, text, hash: digest(text),
      })),
    };
    captures.push(item);
    return item;
  };
  const support = annotation.support.map(({ source, text }) => ({
    kind: "company",
    text,
    evidenceIds: snapshot("claim", source, excerpts.claim).chunks.map(({ id }) => id),
  }));
  for (const label of annotation.suitableChannels) {
    const pinned = snapshot("channel", label.source, excerpts.channel);
    channels.push({
      id: `fixture:${id}:actual-channel`, snapshotId: pinned.snapshotId, evidenceHash: pinned.hash,
      sourceUrl: pinned.url, url: label.url, kind: "careers-page",
      verification: "linked-from-official-site", canSend: false, email: null,
    });
  }
  for (const [ordinal, item] of (reviewedSources ?? []).entries()) {
    snapshot(`control-${ordinal}`, item.source, item.excerpts);
  }
  const observation = annotation.draftExpected
    ? { id, status: "draft", claims: support, channelIds: channels.map(({ id }) => id) }
    : { id, status: "blocked" };
  return { captures, channels, observation };
}

test("all 12 candidates resolve only to synthetic run IDs, including two pinned negative controls", () => {
  assert.equal(candidates.length, 12);
  let positive = 0, negative = 0;
  for (const candidate of candidates) {
    assert.equal(candidate.observation, null);
    const run = syntheticExports(candidate);
    const binding = resolveAppEvidence(candidate, run.captures, run.channels);
    assert.equal(binding.status, "resolved", candidate.id);
    if (candidate.annotation.draftExpected) {
      positive++;
      assert.deepEqual(binding.support[0].evidenceIds, run.observation.claims[0].evidenceIds);
      assert.equal(binding.support[0].snapshotId, run.captures[0].snapshotId);
      assert.equal(binding.channelBindings[0].channelId, run.channels[0].id);
      assert.notEqual(binding.channelBindings[0].channelId, binding.channelBindings[0].annotationId);
      assert.equal(binding.channelBindings[0].snapshotId, run.captures[1].snapshotId);
      assert.deepEqual(binding.channelBindings[0].evidenceIds, run.captures[1].chunks.map(({ id }) => id));
    } else {
      negative++;
      assert.deepEqual(binding.support, []);
      assert.deepEqual(binding.channelBindings, []);
      assert.deepEqual(binding.reviewedSnapshotIds, run.captures.map(({ snapshotId }) => snapshotId));
    }
  }
  assert.deepEqual([positive, negative], [10, 2]);
});

test("Vercel’s pinned excerpts support PR previews without identifying the branch", () => {
  const candidate = candidates.find(({ id }) => id === "vercel-deployment-platform");
  const run = syntheticExports(candidate);
  const evidenceIds = run.captures[0].chunks.map(({ id }) => id);
  // “That branch” has no antecedent in the capture. Valid hashes and IDs
  // cannot establish that it was the production branch.
  run.observation.claims = [
    { kind: "company", evidenceIds,
      text: "Vercel’s Git integration guide describes a unique deployment for previewing pull-request changes." },
    { kind: "company", evidenceIds,
      text: "Vercel’s Git integration guide says a pull request to the production branch can get its own deployment for previewing changes." },
  ];
  const result = scorePublicOutreach({ candidates: [candidate], runs: [run] });
  assert.equal(result.evidenceResolution[0].status, "resolved");
  assert.deepEqual(result.caseResults[0], {
    id: candidate.id, status: "draft", claimsSeen: 2, claimsSupported: 1, contactHit: true,
  });
});

test("rehashed fragments, snapshot digest, exact URL, order and unambiguous app IDs are all required", () => {
  for (const alter of [
    ({ captures }) => { captures[0].url += "#other"; },
    ({ captures }) => { captures[0].hash = "b".repeat(64); },
    ({ captures }) => { captures[0].chunks[0].text += " drift"; },
    ({ captures }) => {
      captures[0].chunks[0].text += " drift";
      captures[0].chunks[0].hash = digest(captures[0].chunks[0].text);
    },
    ({ captures }) => { captures[0].chunks.reverse().forEach((chunk, i) => { chunk.ordinal = i; }); },
    ({ captures }) => { captures[0].chunks.pop(); },
    ({ captures }) => { captures[0].chunks[1].id = captures[0].chunks[0].id; },
    ({ captures }) => { captures[1].chunks[0].id = captures[0].chunks[0].id; },
    ({ captures }) => {
      const clone = structuredClone(captures[0]);
      clone.snapshotId += ":second";
      clone.chunks.forEach((chunk) => { chunk.id += ":second"; });
      captures.push(clone);
    },
  ]) {
    const run = syntheticExports(canonical);
    alter(run);
    assert.equal(resolveAppEvidence(canonical, run.captures, run.channels).status, "unavailable");
  }
});

test("an exact channel ID is admitted only with linked source, exact destination and non-send capability", () => {
  for (const patch of [
    { snapshotId: "other" }, { evidenceHash: "b".repeat(64) }, { sourceUrl: "https://example.invalid/" },
    { url: "https://example.invalid/" }, { kind: "mailbox" }, { verification: "unverified" },
    { canSend: true }, { email: "fixture@example.invalid" },
  ]) {
    const run = syntheticExports(canonical);
    Object.assign(run.channels[0], patch);
    assert.deepEqual(resolveAppEvidence(canonical, run.captures, run.channels), {
      status: "unavailable", reason: "channel-record",
    });
  }
  const run = syntheticExports(canonical);
  run.captures[1].chunks[0].text = "Alternate unreviewed link label";
  run.captures[1].chunks[0].hash = digest(run.captures[1].chunks[0].text);
  assert.deepEqual(resolveAppEvidence(canonical, run.captures, run.channels), {
    status: "unavailable", reason: "channel-snapshot",
  });
});

test("a missing run stays missing; a drifted capture stays unavailable without dropping expected denominators", () => {
  const pos = syntheticExports(canonical);
  const neg = syntheticExports(stripe);
  pos.captures[1].hash = "c".repeat(64);
  neg.captures[0].chunks = [];
  const scored = scorePublicOutreach({ candidates, runs: [pos, neg] });
  assert.equal(scored.missing, 10);
  assert.equal(scored.unavailable, 2);
  assert.deepEqual(scored.expectedDraftCoverage, { numerator: 0, denominator: 10, rate: 0 });
  assert.deepEqual(scored.contactOrChannelHits, { k: 3, numerator: 0, denominator: 10, rate: 0 });
  assert.deepEqual(scored.correctAbstentions, { numerator: 0, denominator: 2, rate: 0 });
  assert.equal(scored.initialSendAudit, null);
  assert.equal(scorePublicOutreach({ candidates, runs: [] }).missing, 12);
});

test("partial or cross-capture citations earn no credit; unknown channel ranks retain their original place", () => {
  const run = syntheticExports(canonical);
  const [valid] = run.observation.claims;
  const ids = valid.evidenceIds;
  run.observation.claims = [
    { ...valid, evidenceIds: [ids[0]] },
    { ...valid, evidenceIds: [ids[0], ids[0]] },
    { ...valid, evidenceIds: [ids[0], run.captures[1].chunks[0].id] },
    { ...valid, evidenceIds: [...ids, run.captures[1].chunks[0].id] },
    { ...valid, evidenceIds: [...ids].reverse() },
  ];
  run.observation.channelIds.unshift(canonical.annotation.suitableChannels[0].id);
  const out = scorePublicOutreach({ candidates, runs: [run], contactTopK: 1 });
  assert.deepEqual(out.claimSupport, { numerator: 1, denominator: 5, rate: 0.2 });
  assert.equal(out.contactOrChannelHits.numerator, 0);
  assert.equal(scorePublicOutreach({ candidates, runs: [run], contactTopK: 2 }).contactOrChannelHits.numerator, 1);
});

test("a pinned, explicit app block is needed for an abstention; unavailable is not a block", () => {
  const run = syntheticExports(stripe);
  assert.equal(scorePublicOutreach({ candidates, runs: [run] }).correctAbstentions.numerator, 1);
  run.observation.status = "unavailable";
  assert.equal(scorePublicOutreach({ candidates, runs: [run] }).correctAbstentions.numerator, 0);
  assert.throws(() => scorePublicOutreach({ candidates, runs: [run, run] }), /ambiguous/);
  assert.throws(() => scorePublicOutreach({ candidates, runs: [{ ...run, observation: { ...run.observation, id: "unknown" } }] }), /unknown/);
});

test("future Q2 freeze validation must retain distinct reviewed pins for both negative controls", () => {
  const controls = candidates.filter(({ annotation }) => !annotation.draftExpected);
  assert.deepEqual(controls.map(({ id }) => id), [
    "dropbox-recruiter-contact-only", "stripe-payments-vacancy-only",
  ]);
  for (const candidate of controls) {
    const { id, annotation, reviewedSources } = candidate;
    const [pin] = reviewedSources;
    const run = syntheticExports(candidate);
    assert.ok(hasReviewedSourcePins(reviewedSources));
    const expected = { status: "unavailable", reason: "control-snapshot" };
    // Flattening to the schema shape loses the exact independent source bytes.
    assert.deepEqual(resolveAppEvidence({ id, annotation }, run.captures, run.channels), expected);
    for (const badSources of [
      [],
      "not an array",
      [null],
      [pin, pin],
      [{ ...pin, excerpts: [...pin.excerpts, "not reviewed"] }],
      [{ ...pin, source: { ...pin.source, snapshotSha256: undefined } }],
      [{ ...pin, source: { ...pin.source, capturedAt: undefined } }],
    ]) {
      assert.equal(hasReviewedSourcePins(badSources), false);
      const out = scorePublicOutreach({
        candidates: [{ ...candidate, reviewedSources: badSources }], runs: [run],
      });
      assert.deepEqual(out.evidenceResolution[0], { id, ...expected });
      assert.deepEqual(out.correctAbstentions, { numerator: 0, denominator: 1, rate: 0 });
    }
  }
});

test("missing or unverified handoff evidence does not hide an emitted unsupported claim", () => {
  for (const reason of ["channel-snapshot", "channel-record", "invalid-or-ambiguous-export"]) {
    const run = syntheticExports(canonical);
    if (reason === "channel-snapshot") run.captures.pop();
    if (reason === "channel-record") Object.assign(run.channels[0], { canSend: true, email: "synthetic@example.invalid" });
    if (reason === "invalid-or-ambiguous-export") run.channels.push(run.channels[0]);
    run.observation.claims.push({
      kind: "company",
      text: "An unreviewed statement emitted by the synthetic draft.",
      evidenceIds: run.observation.claims[0].evidenceIds,
    });
    const out = scorePublicOutreach({ candidates, runs: [run] });
    // The frozen-style joint counters intentionally keep their old interpretation.
    assert.equal(out.unavailable, 1);
    assert.equal(out.claimSupport.rate, null);
    assert.equal(out.evidenceResolution.find(({ id }) => id === canonical.id).reason, reason);
    assert.deepEqual(out.dimensionAudit.companyClaims, {
      emitted: 2, supported: 1, unsupported: 1, unscorable: 0,
      supportAmongJudged: { numerator: 1, denominator: 2, rate: 0.5 },
      verifiedAmongEmitted: { numerator: 1, denominator: 2, rate: 0.5 },
    });
    assert.deepEqual(out.dimensionAudit.browseOnlyHandoffs, {
      k: 3, eligible: 10, observedWithBoundEvidence: 0, missing: 9, unavailable: 1, hits: 0,
      hitRateAmongEligible: { numerator: 0, denominator: 10, rate: 0 },
    });
    assert.equal(out.dimensionAudit.verifiedContacts, null);
    assert.equal(out.initialSendAudit, null);
    assert.doesNotMatch(JSON.stringify(out.dimensionAudit), /synthetic@example\.invalid|unreviewed statement/i);
  }
});

test("missing claim evidence retains unscorable emissions and does not penalize a bound browse-only handoff", () => {
  const run = syntheticExports(canonical);
  run.captures.shift();
  const out = scorePublicOutreach({ candidates: [canonical], runs: [run] });
  assert.equal(out.contactOrChannelHits.numerator, 0);
  assert.deepEqual(out.dimensionAudit.companyClaims, {
    emitted: 1, supported: 0, unsupported: 0, unscorable: 1,
    supportAmongJudged: { numerator: 0, denominator: 0, rate: null },
    verifiedAmongEmitted: { numerator: 0, denominator: 1, rate: 0 },
  });
  assert.equal(out.dimensionAudit.browseOnlyHandoffs.hits, 1);
  assert.deepEqual(out.dimensionAudit.caseResults[0], {
    id: canonical.id, observedStatus: "draft",
    companyClaims: { emitted: 1, supported: 0, unsupported: 0, unscorable: 1, status: "claim-snapshot" },
    browseOnlyChannel: { status: "scored", hit: true },
  });
});

test("unavailable exports and unrecognized earlier ranks retain their place in the dimension audit", () => {
  const run = syntheticExports(canonical);
  run.observation.channelIds.unshift("unverified-contact", "unverified-contact");
  assert.equal(scorePublicOutreach({ candidates, runs: [run], contactTopK: 1 }).dimensionAudit.browseOnlyHandoffs.hits, 0);
  assert.equal(scorePublicOutreach({ candidates, runs: [run], contactTopK: 2 }).dimensionAudit.browseOnlyHandoffs.hits, 1);
  run.captures[1].chunks[0].id = run.captures[0].chunks[0].id;
  const ambiguous = scorePublicOutreach({ candidates, runs: [run] }).dimensionAudit;
  assert.equal(ambiguous.companyClaims.unscorable, 1);
  assert.equal(ambiguous.browseOnlyHandoffs.unavailable, 1);
  assert.equal(ambiguous.browseOnlyHandoffs.hits, 0);
  const outage = { ...run, observation: { id: canonical.id, status: "unavailable" } };
  const audit = scorePublicOutreach({ candidates, runs: [outage] }).dimensionAudit;
  assert.equal(audit.browseOnlyHandoffs.eligible, 10);
  assert.equal(audit.browseOnlyHandoffs.missing, 9);
  assert.equal(audit.browseOnlyHandoffs.unavailable, 1);
  assert.equal(audit.companyClaims.emitted, 0);
});

test("an unavailable legacy draft cannot conceal a malformed company claim", () => {
  const run = syntheticExports(canonical);
  run.captures.pop();
  run.observation.claims.push({ kind: "company", text: "Unreviewed." });
  assert.throws(() => scorePublicOutreach({ candidates, runs: [run] }), /invalid company claim/);
});

test("evidence status reproduces exactly and keeps fixture, annotation and measured counts separate", () => {
  const raw = evidenceStatus();
  assert.equal(raw, readFileSync(new URL("./evidence-status.v1.json", import.meta.url), "utf8"));
  const status = JSON.parse(raw);
  assert.deepEqual(status.syntheticRegression.browseOnlyLinkMatches, { k: 1, numerator: 2, denominator: 2 });
  assert.equal(status.publicCandidateAnnotations.browseOnlyLabels, 10);
  assert.equal(status.publicCandidateAnnotations.observedAppRuns, 0);
  assert.equal(status.publicCandidateAnnotations.absentAppRuns, 12);
  assert.deepEqual(status.measuredOutcomes, {
    companyClaimSupport: null, browseOnlyHandoffHits: null, verifiedContactHits: null,
    realFirstSendDeduplication: null, replyOrBounceStopLatency: null,
  });
  assert.ok(!raw.includes("contactOrChannelHits") && !raw.includes("https://"));
});

test("evidence status rejects mixed observations, send-capable labels and fixture receipt claims", () => {
  const directory = new URL("./public-cases/", import.meta.url);
  const files = readdirSync(directory).filter((name) => name.endsWith(".json"))
    .map((name) => [name, readFileSync(new URL(name, directory))]);
  const fixtureBytes = readFileSync(new URL("./offline-preflight.json", import.meta.url));
  assert.equal(JSON.stringify(buildEvidenceStatus(fixtureBytes, files.toReversed()), null, 2) + "\n", evidenceStatus());
  const editFirst = (edit) => files.map(([name, bytes], index) => {
    const entry = JSON.parse(bytes);
    if (index === 0) edit(entry);
    return [name, JSON.stringify(entry)];
  });
  assert.throws(() => buildEvidenceStatus(fixtureBytes, editFirst((entry) => {
    entry.observation = { status: "draft" };
  })), /annotation-only/u);
  for (const override of [{ canSend: true }, { url: "mailto:sample@example.com" }, { verification: "mailbox-verified" }]) {
    assert.throws(() => buildEvidenceStatus(fixtureBytes, editFirst((entry) => {
      Object.assign(entry.annotation.suitableChannels[0], override);
    })), /browse-only public links/u);
  }
  const fixture = JSON.parse(fixtureBytes);
  fixture.positives.initialSendAudit = { confirmedReceipts: 1 };
  assert.throws(() => buildEvidenceStatus(JSON.stringify(fixture), files), /synthetic ikas report only/u);
});
