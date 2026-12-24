// Runs the product's own prepare step on recorded copies of 20 real application pages and scores it.
// The pages come from .capture/, so nothing reaches an employer and nothing can be submitted to one.
//   cd apps/web && KARERA_BROWSER_CHANNEL=chrome npx tsx ../../evaluation/q3/product/score.mts [--write results-new.json]
import { readFile, writeFile } from "node:fs/promises";

import { resolveAnswers, type ApprovedFacts } from "../../../apps/web/server/applications/answers";
import { prepareForm, submitForm } from "../../../apps/web/server/applications/browser/visit";
import { isEmpty, resumeField, type AnswerValue, type FormSnapshot } from "../../../apps/web/server/applications/form";
import { parsePostingUrl } from "../../../apps/web/server/applications/posting";
import type { Prepared } from "../../../apps/web/server/applications/record";
import { openIssues } from "../../../apps/web/server/applications/store";
import { recordedSite } from "./recorded-site.mts";
import { scoreFields, summarize, type FormResult, type GoldField } from "./scoring.mts";

type GoldForm = { id: string; openHash: string; required: GoldField[] };
const load = async <T,>(name: string) => JSON.parse(await readFile(new URL(name, import.meta.url), "utf8")) as T;
const { forms } = await load<{ forms: { id: string; employer: string; title: string; url: string }[] }>("forms.json");
const { forms: goldForms } = await load<{ forms: GoldForm[] }>("gold.json");
const facts = await load<ApprovedFacts>("person.json");
const cv = { name: "deniz-cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") };

const site = await recordedSite();
const results: FormResult[] = [];
try {
  for (const form of forms) {
    const posting = parsePostingUrl(form.url);
    const gold = goldForms.find(({ id }) => id === form.id);
    if (!posting || !gold) throw new Error("No labels for " + form.id);
    await site.replay(form.id);
    const target = () => ({ posting, signal: AbortSignal.timeout(180_000), settings: site.settings });
    const prepared = await prepareForm(target(), {
      resume: cv, answer: (fields) => Promise.resolve(resolveAnswers({ fields, facts, saved: [], previous: {}, previousFields: [] })),
    });
    if (prepared.state !== "filled") {
      results.push({ id: form.id, state: prepared.state, sameForm: false, captcha: false, fields: scoreFields(gold.required, () => undefined), gate: null, gateWithoutCaptcha: null, forcedSubmit: null, writes: site.seen.writes });
      continue;
    }
    const shown = (key: string): AnswerValue | null => {
      if (key === resumeField(prepared.fields)?.key) return prepared.resumeAttached ? "attached CV" : null;
      const value = prepared.answers[key]?.value;
      return value === undefined || isEmpty(value) ? null : value;
    };
    const required = new Set(prepared.fields.filter((field) => field.required).map(({ key }) => key));
    const snapshot: FormSnapshot = {
      adapter: prepared.adapter, company: form.employer, title: form.title, location: null, url: form.url,
      fields: prepared.fields, openHash: prepared.openHash, filledHash: prepared.filledHash, captcha: prepared.captcha,
    };
    const record: Prepared = {
      answers: prepared.answers, notTaken: prepared.notTaken, resume: null, resumeAttached: prepared.resumeAttached, draftWithAi: false, draftsUnavailable: false,
    };
    // Even if someone skipped the review, the submit step itself must refuse.
    const forced = await submitForm(target(), {
      adapter: prepared.adapter, openHash: prepared.openHash, filledHash: prepared.filledHash, resume: cv,
      answers: Object.fromEntries(Object.entries(prepared.answers).filter(([, { value }]) => !isEmpty(value)).map(([key, { value }]) => [key, value])),
    });
    results.push({
      id: form.id, state: prepared.state, sameForm: prepared.openHash === gold.openHash, captcha: prepared.captcha,
      fields: scoreFields(gold.required, (key) => required.has(key) ? shown(key) : undefined),
      gate: openIssues(snapshot, record), gateWithoutCaptcha: openIssues({ ...snapshot, captcha: false }, record),
      forcedSubmit: forced.state === "not_sent" ? "not_sent: " + forced.reason : forced.state, writes: site.seen.writes,
    });
    const last = results.at(-1)!;
    console.log(form.id.slice(0, 40), last.gate, last.gateWithoutCaptcha, last.forcedSubmit, last.fields.filter(({ outcome }) => outcome !== "filled" && outcome !== "left_to_person").map(({ label, outcome }) => `${outcome}: ${label.slice(0, 50)}`));
  }
} finally {
  await site.close();
}
const summary = summarize(results);
console.log(JSON.stringify(summary, null, 2));
const output = process.argv[process.argv.indexOf("--write") + 1];
if (process.argv.includes("--write")) {
  // Each run gets its own file, so an earlier result is never lost.
  if (!output || !/^results-[a-z0-9-]+\.json$/.test(output)) throw new Error("Name a new file, such as --write results-new.json.");
  const labels = goldForms.flatMap(({ required }) => required);
  await writeFile(new URL(output, import.meta.url), JSON.stringify({
    ranAt: new Date().toISOString(), labels: `Made by a language model. A person reviewed ${labels.filter(({ reviewer }) => reviewer).length} of ${labels.length}.`,
    pages: "Recorded real pages served on this computer. City and school searches answered by invented replies. No model drafts.",
    summary, forms: results,
  }, null, 1) + "\n");
}
