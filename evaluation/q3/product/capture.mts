// Records the public application pages of 20 employers and reads them with the product's own adapters.
// It opens pages and reads fields. It types nothing, and the recorder passes on GET requests only.
//   cd apps/web && KARERA_BROWSER_CHANNEL=chrome npx tsx ../../evaluation/q3/product/capture.mts
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";

import { adapterFor } from "../../../apps/web/server/applications/browser/index";
import { withFormSession } from "../../../apps/web/server/applications/browser/session";
import { formHash, type FormField } from "../../../apps/web/server/applications/form";
import { parsePostingUrl } from "../../../apps/web/server/applications/posting";
import { recordedSite } from "./recorded-site.mts";

type PoolJob = { id: string; url: string; employer: string; title: string };
type CapturedField = Omit<FormField, "options"> & { optionCount?: number; firstOptions?: string[] };
type CapturedForm = { id: string; employer: string; title: string; url: string; captcha: boolean; openHash: string; fields: CapturedField[] };
const perProvider = 10;
// Lists of every university or country say nothing new. The form hash still covers them.
const short = ({ options, ...field }: FormField): CapturedField =>
  options ? { ...field, optionCount: options.length, firstOptions: options.slice(0, 8) } : field;

const { jobs } = JSON.parse(await readFile(new URL("../../q1/benchmark/pool.json", import.meta.url), "utf8")) as { jobs: PoolJob[] };
// One posting per employer, in an order nobody chose.
const order = (id: string) => createHash("sha256").update("karera-q3-forms:" + id).digest("hex");
const employers = new Set<string>();
const queue = [...jobs].sort((a, b) => order(a.id) < order(b.id) ? -1 : 1).flatMap((job) => {
  const posting = parsePostingUrl(job.url);
  if (!posting || employers.has(job.employer)) return [];
  employers.add(job.employer);
  return [{ job, posting }];
});

const site = await recordedSite();
const forms: CapturedForm[] = [];
const skipped: { id: string; state: string }[] = [];
try {
  for (const { job, posting } of queue) {
    if (forms.filter(({ id }) => id.startsWith(posting.provider)).length >= perProvider) continue;
    const adapter = adapterFor(posting);
    site.startRecording();
    const result = await withFormSession(adapter.policy(posting), AbortSignal.timeout(120_000), site.settings, async ({ page }) => {
      const opened = await adapter.open(page, posting);
      return opened.state === "form" ? { ...opened, fields: await adapter.read(page) } : opened;
    }).catch((error: unknown) => ({ state: error instanceof Error ? error.message : "failed" }));
    if ("fields" in result && result.fields.length) {
      await site.save(job.id);
      forms.push({ id: job.id, employer: job.employer, title: job.title, url: job.url, captcha: result.captcha, openHash: formHash(adapter.version, result.fields), fields: result.fields.map(short) });
    } else skipped.push({ id: job.id, state: result.state });
    if (site.seen.writes.length) throw new Error("A write was attempted while recording: " + site.seen.writes.join(", "));
    console.log(job.id, result.state, "fields" in result ? result.fields.length : "");
    await pause(2_000);
  }
} finally {
  await site.close();
}
forms.sort((a, b) => a.id < b.id ? -1 : 1);
await writeFile(new URL("forms.json", import.meta.url), JSON.stringify({ capturedAt: new Date().toISOString(), rule: "One posting per employer from the Q1 pool, ordered by a hash; the first 10 per provider whose form opened.", forms, skipped }, null, 1) + "\n");
