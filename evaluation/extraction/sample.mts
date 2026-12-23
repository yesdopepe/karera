// Draws the postings to label. The order is a hash, so nobody chooses the cases.
// Usage: DATABASE_URL=... npx tsx ../../evaluation/extraction/sample.mts OUT_DIR   (from apps/web)
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { pool } from "../../apps/web/server/db/client";
import { postingText, type JobContent } from "../../apps/web/server/jobs/posting";

const turkiye = ["getmidas", "commencis", "dreamgames", "peakgames", "trendyol", "iyzico", "rollic"];
const europe = ["adyen", "algolia", "canonical", "celonis", "contentful", "contentsquare", "dataiku", "deliveroo", "doctrine", "finn", "flix",
  "gocardless", "graphcore", "hellofresh", "intercom", "isomorphiclabs", "jetbrains", "malt", "mirakl", "monzo", "n26", "octoenergy", "pigment",
  "raisin", "solarisbank", "sonarsource", "stabilityai", "sumup", "swile", "tines", "trivago", "typeform", "veepee", "wolt", "younited", "zopa", "brevo"];
const rank = (value: string) => createHash("sha256").update("karera-extraction-v1:" + value).digest("hex");

type Row = { source_job_id: string; content_hash: string; canonical_url: string; normalized: JobContent };
const { rows } = await pool.query<Row>(`select j.source_job_id, v.content_hash, j.canonical_url, v.normalized
  from jobs j join job_versions v on v.id = j.current_version_id where j.is_active`);
const ordered = rows.sort((a, b) => rank(a.source_job_id) < rank(b.source_job_id) ? -1 : 1);
const board = (row: Row) => row.source_job_id.split(":")[0]!;
// Half of the non-Turkish cases are engineering or data titles, the roles most users want.
const technical = (row: Row) => /engineer|developer|data|machine learning|scientist|research|analyst|security|mobile/i.test(row.normalized.title);
const chosen: Row[] = [];
function take(count: number, accept: (row: Row) => boolean) {
  for (const row of ordered) {
    if (!count) return;
    if (chosen.some((item) => board(item) === board(row)) || !accept(row)) continue;
    chosen.push(row);
    count -= 1;
  }
}
take(7, (row) => turkiye.includes(board(row)));
take(5, (row) => europe.includes(board(row)) && technical(row));
take(4, (row) => europe.includes(board(row)));
take(5, (row) => !turkiye.includes(board(row)) && !europe.includes(board(row)) && technical(row));
take(4, (row) => !turkiye.includes(board(row)) && !europe.includes(board(row)));

const out = process.argv[2];
if (!out) throw new Error("Give an output directory outside the repository: the postings belong to the employers.");
await mkdir(out, { recursive: true });
for (const [index, row] of chosen.entries()) {
  await writeFile(join(out, String(index + 1).padStart(2, "0") + ".txt"), `${row.source_job_id}\n${row.canonical_url}\n${row.content_hash}\n=====\n${postingText(row.normalized)}\n`);
}
process.stdout.write(`${chosen.length} postings written\n`);
await pool.end();
