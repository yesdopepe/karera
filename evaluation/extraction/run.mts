// Measures field accuracy against labels.v1.json. The labels were written first.
// Usage, from apps/web, with DATABASE_URL and the Together key in the environment:
//   npx tsx ../../evaluation/extraction/run.mts [--write FILE]
import { readFile, writeFile } from "node:fs/promises";

import { pool } from "../../apps/web/server/db/client";
import { extractedFields, extractFeatures, extractionVersion } from "../../apps/web/server/jobs/extract";
import { postingText, type JobContent } from "../../apps/web/server/jobs/posting";
import { createLlm } from "../../apps/web/server/llm/client";

type Field = (typeof extractedFields)[number];
type Labels = Record<Field, string | null>;
type Case = { id: string; sourceJobId: string; contentHash: string; labels: Labels };
const { cases, version } = JSON.parse(await readFile(new URL("labels.v1.json", import.meta.url), "utf8")) as { cases: Case[]; version: string };

let usage = { prompt_tokens: 0, completion_tokens: 0 };
const llm = createLlm({
  claim: async () => true,
  send: async (input, init) => {
    const response = await fetch(input, init);
    const body = await response.clone().json().catch(() => null) as { usage?: typeof usage } | null;
    usage = {
      prompt_tokens: usage.prompt_tokens + (body?.usage?.prompt_tokens ?? 0),
      completion_tokens: usage.completion_tokens + (body?.usage?.completion_tokens ?? 0),
    };
    return response;
  },
});

const results: { id: string; sourceJobId: string; predicted: Labels | null; evidence: Record<string, string>; error?: string }[] = [];
for (const item of cases) {
  const { rows } = await pool.query<{ normalized: JobContent }>(`select v.normalized from job_versions v join jobs j on j.id = v.job_id
    where j.source_job_id = $1 and v.content_hash = $2`, [item.sourceJobId, item.contentHash]);
  if (!rows[0]) throw new Error("The labeled version of " + item.sourceJobId + " is not in this database");
  try {
    const { values, evidence } = await extractFeatures(llm, postingText(rows[0].normalized));
    results.push({ id: item.id, sourceJobId: item.sourceJobId, predicted: values, evidence });
  } catch (error) {
    results.push({ id: item.id, sourceJobId: item.sourceJobId, predicted: null, evidence: {}, error: String((error as { code?: string }).code ?? "error") });
  }
}

const fields = Object.fromEntries(extractedFields.map((field) => {
  const rows = cases.map((item, index) => ({ gold: item.labels[field], predicted: results[index]!.predicted?.[field] ?? null, id: item.id }));
  const stated = rows.filter((row) => row.gold !== null);
  const given = rows.filter((row) => row.predicted !== null);
  return [field, {
    accuracy: rows.filter((row) => row.gold === row.predicted).length / rows.length,
    correct: rows.filter((row) => row.gold === row.predicted).length, cases: rows.length,
    precision: given.length ? given.filter((row) => row.gold === row.predicted).length / given.length : null,
    recall: stated.length ? stated.filter((row) => row.gold === row.predicted).length / stated.length : null,
    mistakes: rows.filter((row) => row.gold !== row.predicted).map((row) => ({ id: row.id, label: row.gold, model: row.predicted })),
  }];
}));
const total = Object.values(fields).reduce((sum, field) => sum + field.correct, 0);
const report = {
  labels: version, extractionVersion, model: llm.model, ranAt: new Date().toISOString(),
  failedCalls: results.filter((row) => row.error).length,
  overallAccuracy: total / (cases.length * extractedFields.length), usage, fields, results,
};
const target = process.argv[2] === "--write" ? process.argv[3] : undefined;
if (target) await writeFile(target, JSON.stringify(report, null, 2) + "\n");
process.stdout.write(JSON.stringify({ ...report, results: undefined }, null, 1) + "\n");
await pool.end();
