import { createHash } from "node:crypto";
import { expect } from "vitest";

import { createCampaign, transitionCampaign } from "../../apps/web/server/outreach/campaign";
import { campaignSimulation } from "../../apps/web/server/outreach/campaign-simulation";
import { makePilotReview } from "../../apps/web/server/outreach/pilot";
import { gatherIkasResearch, type ResearchInput } from "../../apps/web/server/outreach/research";
import { ikasGold, sourceLabels } from "./ikas-gold.mjs";
import { scoreOutreach } from "./score.mjs";

// Synthetic HTML, not archived websites. Fixtures deliberately do not import the source catalog.
const aboutUrl = "https://ikas.com/tr/hakkimizda";
const careersUrl = "https://ikas.hrpanda.co/tr";
const footer = `<footer><a href="${careersUrl}">Kariyer</a></footer>`;
// Pin reviewed-fragments/v2 independently of the extractor and its reviewedTopic helper.
const api = [
  "ikas provides API's to make it possible for customers to create their custom integrations with Private Apps.",
  "--request POST 'https://api.myikas.com/api/v1/admin/graphql'",
];
const theme = [
  "Themes are the building block of ikas storefronts.",
  "This version of the docs is only for early access and beta testers.",
];
const article = (pieces: string[]) => `<article><p>${pieces.join("</p><p>")}</p></article>`;
const apiIntro = "ikas provides API's to make it possible for customers to create their custom integrations with Private Apps.";
const apiDocs = `<article><p>${apiIntro}</p><code>curl --request POST 'https://api.myikas.com/api/v1/admin/graphql'</code></article>`;
const themeDocs = article([
  "Themes are the building block of ikas storefronts.",
  "This version of the docs is only for early access and beta testers.",
]);
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const positives = [
  { gold: ikasGold[0], claim: "documented-api", source: sourceLabels["api-docs"], fragments: api, docs: apiDocs },
  { gold: ikasGold[1], claim: "documented-theme", source: sourceLabels["theme-docs"], fragments: theme, docs: themeDocs },
] as const;

async function research(claim: ResearchInput["claim"], docs: string | null, about: string | null) {
  const calls: unknown[] = [];
  const result = await gatherIkasResearch({ claim, tone: "concise" }, async (url, options) => {
    calls.push([url, options?.method]);
    const body = url === aboutUrl ? about : docs;
    return new Response(body, { status: body === null ? 503 : 200, headers: { "content-type": "text/html" } });
  });
  const expectedUrl = claim === "documented-api" ? sourceLabels["api-docs"].url : sourceLabels["theme-docs"].url;
  expect(calls).toEqual(claim === "hiring-claim" ? [] : [[expectedUrl, "GET"], [aboutUrl, "GET"]]);
  return result;
}

async function scorePositives() {
  const observations = [];
  for (const { gold, claim, source, fragments, docs } of positives) {
    const result = await research(claim, docs, footer);
    const pilot = makePilotReview({ claim, tone: "concise" });
    if (result.state !== "available" || !pilot) throw new Error(`No positive result: ${gold.id}`);
    expect(result.factCapture).toMatchObject({
      url: source.url, responseHash: sha256(docs), content: fragments.join("\n"), contentHash: sha256(fragments.join("\n")),
      chunks: fragments.map((text) => ({ text, hash: sha256(text) })),
    });
    expect(pilot.evidence).toMatchObject({ url: result.factCapture.url, id: source.id });
    expect(pilot.draft.claims).toEqual([{
      kind: "company", text: gold.support[0].text, evidenceIds: [source.id], portfolioRecordIds: [],
    }]);
    expect(result.channelCapture).toMatchObject({
      url: aboutUrl, responseHash: sha256(footer), chunks: [{ text: careersUrl, hash: sha256(careersUrl) }],
    });
    expect(result.channel).toMatchObject({
      kind: "careers-page", url: careersUrl, sourceUrl: aboutUrl, verification: "linked-from-official-site",
      canSend: false, email: null,
    });
    observations.push({ id: gold.id, status: "draft", claims: pilot.draft.claims, channelIds: [result.channel?.id] });
  }
  const cases = positives.map(({ gold }) => ({ ...gold, suitableChannels: ["ikas-careers"] }));
  const score = scoreOutreach({ cases, observations, contactTopK: 1 });
  expect(score.fullySupportedDraftCoverage.rate).toBe(1);
  expect(score.contactOrChannelHits.rate).toBe(1);
  return score;
}

async function checkControls() {
  const facts = [];
  for (const [id, claim, docs, expected] of [
    ["unsupported-hiring", "hiring-claim", apiDocs, "unsupported"],
    ["incomplete-evidence", "documented-api", article([apiIntro]), "unsupported"],
    ["hidden-evidence", "documented-theme", `<div hidden>${themeDocs}</div>`, "unsupported"],
    ["documentation-outage", "documented-api", null, "unavailable"],
  ] as const) {
    const result = await research(claim, docs, footer);
    expect(result).toEqual({ state: expected });
    facts.push({ id, state: result.state });
  }
  const channels = [];
  for (const [id, about] of [
    ["unapproved-link", footer.replace(careersUrl, "https://other.example.invalid/")],
    ["hidden-link", `<div aria-hidden="true">${footer}</div>`],
    ["company-page-outage", null],
  ] as const) {
    const result = await research("documented-api", apiDocs, about);
    expect(result).toMatchObject({ state: "available", channel: null, channelCapture: null });
    if (result.state !== "available") throw new Error("Missing independent company evidence");
    channels.push({ id, facts: result.state, channel: result.channel });
  }
  return { facts, channels };
}

// Both lexical anchors survive the retraction. This distinct regression must
// block even on a snapshot update; it is not a third positive role.
async function contextDiagnostic() {
  const result = await research("documented-api", article([
    "We no longer support custom integrations with Private Apps.",
    "The /api/v1/admin/graphql endpoint has been retired.",
  ]), footer);
  expect(result).toEqual({ state: "unsupported" });
  return {
    id: "synthetic-negated-api",
    expected: "unsupported",
    observed: result.state,
    passed: result.state === "unsupported",
  };
}

function checkStops() {
  const owner = "q2-synthetic";
  const at = new Date("2026-12-09T10:00:00Z");
  const results = [];
  for (const kind of ["reply", "bounce", "disabled"] as const) {
    const record = createCampaign(owner, {
      recipients: ["sample-1", "sample-2"], tone: "concise", followUpDays: kind === "disabled" ? [] : [3, 8],
    }, at);
    const { review } = transitionCampaign(record, owner, {
      type: "approve", reviewId: record.review.reviewId, expectedPayloadHash: record.review.payloadHash,
    }, at).record;
    if (review.status !== "approved") throw new Error("Expected an inert dry-run receipt");
    const plan = campaignSimulation(review, kind === "disabled" ? [] : [{
      kind, recipientId: "sample-1", receiptId: review.receipt.id,
      eventId: "23937c98-e3be-4268-85fb-0087c9a5a64d", recordedAt: "2026-12-10T10:00:00Z",
    }]);
    expect(plan).toMatchObject({ emailsSent: 0, scheduledJobs: 0 });
    const decisions = plan.followUps.map(({ recipientId, daysAfterInitial, status, reason }) =>
      [recipientId, daysAfterInitial, status, reason ?? null]);
    expect(decisions).toEqual(kind === "disabled" ? [] : [
      ["sample-1", 3, "would-cancel", kind], ["sample-1", 8, "would-cancel", kind],
      ["sample-2", 3, "hypothetical", null], ["sample-2", 8, "hypothetical", null],
    ]);
    results.push({
      kind,
      wouldCancel: plan.followUps.filter(({ status }) => status === "would-cancel").length,
      stillHypothetical: plan.followUps.filter(({ status }) => status === "hypothetical").length,
    });
  }
  return results;
}

export async function offlinePreflight() {
  return {
    scope: "Synthetic HTML, one company, two templates, one shared careers URL. Not Q2 acceptance.",
    positives: await scorePositives(),
    controls: await checkControls(),
    simulation: checkStops(),
    contextDiagnostic: await contextDiagnostic(),
    liveDeliveryAndStopLatency: null,
  };
}
