import assert from "node:assert/strict";
import test from "node:test";
import { scoreOutreach } from "./score.mjs";
import { ikasGold, sourceLabels } from "./ikas-gold.mjs";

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
