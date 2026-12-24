import { randomUUID } from "node:crypto";
import type pg from "pg";

import type { ModelScript } from "./model";
import { modelOrigin } from "./settings";

export async function teach(...scripts: ModelScript[]) {
  for (const script of scripts) await fetch(modelOrigin + "/script", { method: "POST", body: JSON.stringify(script) });
}

/** A stored posting, as the job reader saves it. */
export async function addJob(database: pg.Pool, details: { title: string; company: string; location?: string }) {
  const id = randomUUID();
  const board = "example" + id.slice(0, 8);
  const location = details.location ?? "Berlin";
  await database.query(`insert into jobs (id, source, source_job_id, canonical_url, title, company_name, location, search_text) values ($1, 'lever', $2, $3, $4, $5, $6, $7)`,
    [id, `${board}:${id}`, `https://jobs.lever.co/${board}/${id}`, details.title, details.company, location, ` ${details.title} ${details.company} ${location}`.toLowerCase()]);
  const { rows: [version] } = await database.query<{ id: string }>(`insert into job_versions (job_id, fetched_at, content_hash, raw_content, normalized, extraction_version) values ($1, now(), $2, '{}', $3, 'test') returning id`,
    [id, id, JSON.stringify({ ...details, location, description: "Build data pipelines in Python.", department: null, team: null, commitment: null })]);
  await database.query("update jobs set current_version_id = $2 where id = $1", [id, version?.id]);
  return { id, ...details };
}

/** A form that is filled in and waits, as the worker leaves it. The posting does not exist, so nothing can be sent anywhere. */
export async function addApplication(database: pg.Pool, userId: string, details: { title: string; company: string; missing?: boolean }) {
  const job = await addJob(database, details);
  const { rows: [workflow] } = await database.query<{ id: string }>("insert into workflows (user_id, type, status) values ($1, 'application', 'waiting_approval') returning id", [userId]);
  const { rows: [resume] } = await database.query<{ revision: string }>(`insert into candidate_resumes (user_id, filename, mime_type, bytes) values ($1, 'ada-example-cv.pdf', 'application/pdf', $2)
    on conflict (user_id) do update set filename = excluded.filename returning revision`, [userId, Buffer.from("%PDF-1.4 synthetic")]);
  const field = (key: string, label: string) => ({ key, label, kind: "text", required: true, section: "main" });
  const person = { kind: "person" };
  const { rows: [application] } = await database.query<{ id: string }>(
    `insert into applications (user_id, job_id, workflow_id, provider, status, handoff_reason, form_snapshot, mapped_fields) values ($1, $2, $3, 'lever', $4, $5, $6, $7) returning id`,
    [userId, job.id, workflow?.id, details.missing ? "needs_user" : "ready_for_preview", details.missing ? "missing_answers" : null, JSON.stringify({
      adapter: "lever-v1", company: details.company, title: details.title, location: "Berlin", url: "https://jobs.lever.co/example/none", openHash: "a", filledHash: "b", captcha: false,
      fields: [field("name", "Full name"), field("email", "Email"), field("notice", "Notice period"), field("why", "Why this role?")],
    }), JSON.stringify({
      answers: { name: { value: "Ada Example", source: person }, email: { value: "ada@example.com", source: person }, why: { value: "I built the event pipeline at my last job.", source: person }, ...(details.missing ? {} : { notice: { value: "4 weeks", source: person } }) },
      notTaken: [], resume: { revision: resume?.revision, filename: "ada-example-cv.pdf" }, resumeAttached: true, draftWithAi: false, draftsUnavailable: false,
    })]);
  if (!application) throw new Error("Application was not stored");
  return { id: application.id, job };
}
