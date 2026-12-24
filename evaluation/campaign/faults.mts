import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { FakeGoogle, type SendFault } from "../../apps/web/server/campaigns/test-fixtures/fake-google";
import { evaluationEnv, startWorker, until, type Running } from "./harness.mts";

/**
 * Runs the real approval code, the real queue and two real worker processes
 * against PostgreSQL and a local HTTP stand-in for Google, and breaks them on
 * purpose. What the stand-in accepted is the truth every case is judged by.
 */
type Row = { id: string; sequence: number; recipient: string; status: string; stop_reason: string | null; failure_code: string | null; attempts: number; replied_at: Date | null };
type Outcome = { observed: Record<string, unknown>; passed: boolean };

const google = await new FakeGoogle().start();
const allowed = Array.from({ length: 80 }, (_, index) => `person${index}@people.example.com`);
Object.assign(process.env, evaluationEnv(google, allowed));
const env = Object.fromEntries(Object.entries(process.env).flatMap(([key, value]) => value === undefined ? [] : [[key, value]]));
const { db, pool } = await import("../../apps/web/server/db/client");
const { queueClient, queueSchema } = await import("../../apps/web/server/queue/client");
const { createGmailProvider } = await import("../../apps/web/server/mail/connection");
const { approveCampaign, resumeCampaign } = await import("../../apps/web/server/campaigns/lifecycle");
const { readCampaign } = await import("../../apps/web/server/campaigns/view");
const { campaignRows, seedDraft, seedGmail, seedUser } = await import("../../apps/web/server/campaigns/test-fixtures/seed");

const gmail = createGmailProvider(db, google.http);
const users: string[] = [];
let nextPerson = 0;
const people = (count: number) => Array.from({ length: count }, () => ({ email: allowed[nextPerson++] ?? "" }));
let workers: Running[] = [];
const startWorkers = async () => { workers = await Promise.all([startWorker(env, 3111), startWorker(env, 3112)]); };
const killWorkers = async () => { await Promise.all(workers.map((worker) => worker.stop("SIGKILL"))); };

async function newUser() {
  const actor = await seedUser(db);
  users.push(actor.userId);
  const account = await seedGmail(db, google, actor.userId, process.env.BETTER_AUTH_SECRET ?? "");
  return { actor, account };
}
type Actor = Awaited<ReturnType<typeof newUser>>["actor"];

/** Approves exactly what the campaign page would show. */
async function approve(actor: Actor, count: number, settings: Parameters<typeof seedDraft>[3] = {}) {
  const to = people(count);
  const { campaignId } = await seedDraft(db, actor.userId, to, settings);
  const view = await readCampaign(db, actor, campaignId, await gmail.status(actor.userId));
  if (!view.hash) throw new Error("The draft cannot be approved");
  await approveCampaign(db, gmail, actor, { campaignId, expectedHash: view.hash });
  return { campaignId, to: to.map(({ email }) => email) };
}
const rowsOf = async (campaignId: string) => (await pool.query<Row>("select * from messages where campaign_id = $1 order by recipient, sequence", [campaignId])).rows;
const statusOf = async (campaignId: string) => (await pool.query<{ status: string; stop_reason: string | null }>("select status, stop_reason from campaigns where id = $1", [campaignId])).rows[0];
const settled = (campaignId: string, statuses: string[], sequence = 0, timeoutMs = 90_000) => until(`${statuses.join(" or ")} in ${campaignId}`, async () => {
  const rows = (await rowsOf(campaignId)).filter((row) => row.sequence === sequence);
  return rows.length > 0 && rows.every(({ status }) => statuses.includes(status)) && rows;
}, timeoutMs);
/** The clock cannot be moved in another process, so the planned time is. It is not part of the approval. */
const makeDue = (campaignId: string, sequence: number) => pool.query("update messages set scheduled_at = now() where campaign_id = $1 and sequence = $2 and status = 'queued'", [campaignId, sequence]);
const sentCount = (recipients: string[]) => recipients.map((recipient) => google.sentTo(recipient).length);

/** Jobs with different keys, so the queue itself does not remove the duplicates. */
async function duplicateJobs(messageIds: string[], copies: number) {
  const boss = await queueClient();
  await Promise.all(messageIds.flatMap((messageId) => Array.from({ length: copies }, () => boss.send("outreach.send", { messageId }, { singletonKey: randomUUID() }))));
}

/** One email meets one fault. `emails` is how many the recipient may end up with. */
async function single(fault: SendFault | null, expected: string[], check: { attempts?: number } = {}): Promise<Outcome> {
  const { actor } = await newUser();
  google.sendFaults = fault ? [fault] : [];
  const { campaignId, to } = await approve(actor, 1);
  const [first] = await settled(campaignId, expected);
  // Twenty more jobs for the same email must change nothing.
  await duplicateJobs([first?.id ?? ""], 20);
  await until("the extra jobs", async () => (await openJobs()) === 0);
  const [after] = await rowsOf(campaignId);
  const accepted = sentCount(to)[0] ?? 0;
  return {
    observed: { status: after?.status, reason: after?.failure_code, attempts: after?.attempts, emailsAccepted: accepted },
    passed: expected.includes(after?.status ?? "") && accepted <= 1 && (check.attempts === undefined || after?.attempts === check.attempts),
  };
}
async function openJobs() {
  const { rows } = await pool.query<{ open: number }>(`select count(*)::int as open from ${queueSchema}.job where name = 'outreach.send' and state in ('created', 'active', 'retry')`);
  return rows[0]?.open ?? 0;
}

/** Google accepted, Karera never heard: the Sent folder is the only proof. */
async function confirmedLater(fault: SendFault): Promise<Outcome> {
  const { actor } = await newUser();
  google.sendFaults = [fault];
  const { campaignId, to } = await approve(actor, 1, { followUpEnabled: true });
  const [unsure] = await settled(campaignId, ["outcome_unknown", "sent"]);
  const [found] = await settled(campaignId, ["sent"], 0, 150_000);
  return { observed: { before: unsure?.failure_code, after: found?.status, emailsAccepted: sentCount(to)[0] }, passed: found?.status === "sent" && sentCount(to)[0] === 1 };
}

async function crash(accepted: boolean): Promise<Outcome> {
  const { actor } = await newUser();
  google.sendFaults = [{ kind: accepted ? "hang_after_accept" : "hang_before_accept" }];
  const killed = new Promise<void>((resolve) => { google.onHang = () => { void killWorkers().then(resolve); }; });
  const { campaignId, to } = await approve(actor, 1, { followUpEnabled: true });
  await killed;
  google.onHang = null;
  const [claimed] = await rowsOf(campaignId);
  await startWorkers();
  await duplicateJobs([claimed?.id ?? ""], 20);
  // Six minutes pass: longer than any live call can take.
  await pool.query("update messages set claimed_at = claimed_at - interval '6 minutes' where id = $1 and status = 'sending'", [claimed?.id]);
  const [after] = await settled(campaignId, accepted ? ["sent"] : ["outcome_unknown"], 0, 330_000);
  const emails = sentCount(to)[0];
  return { observed: { atCrash: claimed?.status, after: after?.status, reason: after?.failure_code, emailsAccepted: emails }, passed: claimed?.status === "sending" && emails === (accepted ? 1 : 0) };
}

async function retried(fault: SendFault, refused = "queued"): Promise<Outcome> {
  const { actor } = await newUser();
  google.sendFaults = [fault];
  const { campaignId, to } = await approve(actor, 1);
  const waiting = await until("a new time", async () => (await rowsOf(campaignId)).find((row) => row.status === refused && row.failure_code));
  const { rows } = await pool.query<{ wait: number }>("select extract(epoch from scheduled_at - now())::int as wait from messages where id = $1", [waiting.id]);
  const before = sentCount(to)[0];
  await makeDue(campaignId, 0);
  const [after] = await settled(campaignId, ["sent"], 0, 90_000);
  return {
    observed: { reason: waiting.failure_code, waitSeconds: rows[0]?.wait, acceptedBeforeRetry: before, after: after?.status, emailsAccepted: sentCount(to)[0] },
    passed: before === 0 && sentCount(to)[0] === 1 && (rows[0]?.wait ?? 0) > 60,
  };
}

const latency = { reply: [] as number[], bounce: [] as number[] };
/** Answers arrive at different moments of the sync minute, through the real schedule. */
async function answered(kind: "reply" | "bounce", count: number): Promise<Outcome> {
  const { actor } = await newUser();
  const { campaignId, to } = await approve(actor, count, { followUpEnabled: true, dailyLimit: 50 });
  await makeDue(campaignId, 0);
  await settled(campaignId, ["sent"], 0, 150_000);
  const arrived = new Map<string, number>();
  const waits: number[] = [];
  const watch = until(`every ${kind}`, async () => {
    for (const row of await rowsOf(campaignId)) {
      const at = arrived.get(row.recipient);
      if (row.sequence === 1 && row.status === "cancelled" && at) {
        waits.push((Date.now() - at) / 1000);
        arrived.delete(row.recipient);
      }
    }
    return waits.length === count;
  }, 320_000);
  for (const recipient of to) {
    const [mail] = google.sentTo(recipient);
    if (!mail) throw new Error("Nothing to answer");
    arrived.set(recipient, Date.now());
    if (kind === "reply") google.reply(mail); else google.bounce(mail, { sameThread: arrived.size % 2 === 0 });
    await new Promise((resolve) => setTimeout(resolve, 4_000 + Math.random() * 4_000));
  }
  await watch;
  latency[kind].push(...waits);
  const rows = await rowsOf(campaignId);
  const { rows: suppressed } = await pool.query("select 1 from suppressions where user_id = $1", [actor.userId]);
  const reasons = new Set(rows.filter(({ sequence }) => sequence === 1).map((row) => row.stop_reason));
  return {
    observed: { cancelled: waits.length, longestSeconds: Math.round(Math.max(...waits)), suppressed: suppressed.length, reasons: [...reasons] },
    passed: Math.max(...waits) < 300 && reasons.size === 1 && reasons.has(kind) && suppressed.length === (kind === "bounce" ? count : 0) && sentCount(to).every((value) => value === 1),
  };
}

const cases: { id: string; rule: string; run: () => Promise<Outcome> }[] = [
  { id: "no-fault", rule: "One approval sends one email; 20 duplicate jobs add nothing", run: () => single(null, ["sent"]) },
  { id: "timeout-after-accept", rule: "No answer from Google: never sent again, confirmed later from the Sent folder", run: () => confirmedLater({ kind: "hang_after_accept" }) },
  { id: "connection-lost-after-accept", rule: "Connection lost: never sent again, confirmed later", run: () => confirmedLater({ kind: "drop_after_accept" }) },
  { id: "error-500-after-accept", rule: "Google fails after accepting: never sent again, confirmed later", run: () => confirmedLater({ kind: "status", status: 500, accept: true }) },
  { id: "error-503-before-accept", rule: "Google fails and nothing left: still not repeated, because Karera cannot know", run: () => single({ kind: "status", status: 503 }, ["outcome_unknown"], { attempts: 1 }) },
  { id: "unreadable-success", rule: "An unreadable success is confirmed from the Sent folder", run: () => confirmedLater({ kind: "malformed_success" }) },
  { id: "refused-400", rule: "Google rejects the email: failed, not repeated", run: () => single({ kind: "status", status: 400 }, ["failed"], { attempts: 1 }) },
  { id: "unauthorized-401", rule: "Token refused: new token, one more try, one email", run: () => retried({ kind: "status", status: 401 }) },
  { id: "rate-limit-429", rule: "Rate limit before acceptance: waits as long as Google asks, then one email", run: () => retried({ kind: "status", status: 429, headers: { "Retry-After": "600" } }) },
  { id: "permission-revoked", rule: "Permission removed at Google: campaign pauses, continues only after reconnecting", run: async () => {
    const { actor, account } = await newUser();
    const to = people(1);
    const { campaignId } = await seedDraft(db, actor.userId, to, { followUpEnabled: true });
    const view = await readCampaign(db, actor, campaignId, await gmail.status(actor.userId));
    await approveCampaign(db, gmail, actor, { campaignId, expectedHash: view.hash ?? "" });
    await settled(campaignId, ["sent"]);
    google.revokeAccess(account.email);
    await gmail.expireToken(actor.userId);
    await makeDue(campaignId, 1);
    const paused = await until("a pause", async () => { const row = await statusOf(campaignId); return row?.status === "paused" && row; }, 90_000);
    const refused = await resumeCampaign(db, gmail, actor, campaignId).then(() => false, () => true);
    const emails = sentCount(to.map(({ email }) => email))[0];
    return { observed: { ...paused, resumeRefused: refused, emailsAccepted: emails }, passed: paused.stop_reason === "gmail_reconnect" && refused && emails === 1 };
  } },
  { id: "changed-after-approval", rule: "Text changed behind the approval: nothing is sent", run: async () => {
    const { actor } = await newUser();
    const { campaignId, to } = await approve(actor, 1, { followUpEnabled: true });
    await settled(campaignId, ["sent"]);
    await pool.query("update messages set body = body || ' changed' where campaign_id = $1 and sequence = 1", [campaignId]);
    await makeDue(campaignId, 1);
    const stopped = await until("a stop", async () => { const row = await statusOf(campaignId); return row?.status === "failed" && row; }, 90_000);
    return { observed: { ...stopped, emailsAccepted: sentCount(to)[0] }, passed: stopped.stop_reason === "approval_changed" && sentCount(to)[0] === 1 };
  } },
  { id: "two-workers-and-duplicates", rule: "Two workers, 12 people, 5 jobs each: one email per person", run: async () => {
    const { actor } = await newUser();
    const { campaignId, to } = await approve(actor, 12, { dailyLimit: 50 });
    await makeDue(campaignId, 0);
    await duplicateJobs((await rowsOf(campaignId)).map(({ id }) => id), 5);
    await settled(campaignId, ["sent"], 0, 150_000);
    await until("the extra jobs", async () => (await openJobs()) === 0);
    const counts = sentCount(to);
    const busy = workers.map(({ lines }) => lines.filter((line) => line.includes('"result":"sent"')).length);
    return { observed: { people: to.length, emailsAccepted: counts.reduce((a, b) => a + b, 0), mostPerPerson: Math.max(...counts), sentPerWorkerSoFar: busy }, passed: counts.every((value) => value === 1) };
  } },
  { id: "daily-limit", rule: "Two campaigns share one limit of 5 in 24 hours", run: async () => {
    const { actor } = await newUser();
    const one = await approve(actor, 4, { dailyLimit: 5 });
    const two = await approve(actor, 4, { dailyLimit: 5 });
    await makeDue(one.campaignId, 0);
    await makeDue(two.campaignId, 0);
    await duplicateJobs([...await rowsOf(one.campaignId), ...await rowsOf(two.campaignId)].map(({ id }) => id), 3);
    await until("the jobs", async () => (await openJobs()) === 0);
    const total = sentCount([...one.to, ...two.to]).reduce((a, b) => a + b, 0);
    const waiting = [...await rowsOf(one.campaignId), ...await rowsOf(two.campaignId)].filter(({ status }) => status === "queued").length;
    return { observed: { planned: 8, emailsAccepted: total, waiting }, passed: total === 5 && waiting === 3 };
  } },
  { id: "reply-during-send", rule: "A reply that lands while the first email is still being confirmed cancels the follow-up", run: async () => {
    const { actor } = await newUser();
    google.sendFaults = [{ kind: "delay", ms: 3_000 }];
    google.onSend = (mail) => { google.onSend = null; google.reply(mail); };
    const { campaignId, to } = await approve(actor, 1, { followUpEnabled: true });
    const [followUp] = await settled(campaignId, ["cancelled"], 1, 150_000);
    return { observed: { followUp: followUp?.status, reason: followUp?.stop_reason, emailsAccepted: sentCount(to)[0] }, passed: followUp?.stop_reason === "reply" && sentCount(to)[0] === 1 };
  } },
  { id: "reply-just-before-follow-up", rule: "A follow-up job reads the conversation first, so an unsynced reply still stops it", run: async () => {
    const { actor } = await newUser();
    const { campaignId, to } = await approve(actor, 1, { followUpEnabled: true });
    await settled(campaignId, ["sent"]);
    const [mail] = google.sentTo(to[0] ?? "");
    if (mail) google.reply(mail);
    await makeDue(campaignId, 1);
    const followUp = (await rowsOf(campaignId)).find(({ sequence }) => sequence === 1);
    await duplicateJobs([followUp?.id ?? ""], 5);
    const [after] = await settled(campaignId, ["cancelled"], 1, 60_000);
    return { observed: { followUp: after?.status, reason: after?.stop_reason, emailsAccepted: sentCount(to)[0] }, passed: after?.stop_reason === "reply" && sentCount(to)[0] === 1 };
  } },
  { id: "follow-up-thread", rule: "Without a reply the follow-up goes out in the same conversation with the right headers", run: async () => {
    const { actor } = await newUser();
    const { campaignId, to } = await approve(actor, 1, { followUpEnabled: true });
    await settled(campaignId, ["sent"]);
    await makeDue(campaignId, 1);
    await settled(campaignId, ["sent"], 1, 90_000);
    const [first, second] = google.sentTo(to[0] ?? "");
    const inThread = Boolean(first && second && first.threadId === second.threadId && second.headers["in-reply-to"] === first.headers["message-id"] && second.headers.references === first.headers["message-id"]);
    return { observed: { emailsAccepted: sentCount(to)[0], sameConversation: inThread, campaign: (await campaignRows(db, campaignId)).campaign.status }, passed: inThread && sentCount(to)[0] === 2 };
  } },
  { id: "replies", rule: "10 replies at different moments: every follow-up cancelled within 5 minutes", run: () => answered("reply", 10) },
  { id: "bounces", rule: "6 bounces, half outside the conversation: follow-ups cancelled within 5 minutes and addresses blocked", run: () => answered("bounce", 6) },
  { id: "crash-after-accept", rule: "Both workers killed after Google accepted: found in Sent, not sent again", run: () => crash(true) },
  { id: "crash-before-accept", rule: "Both workers killed before Google accepted: marked not confirmed, not sent again", run: () => crash(false) },
];

const only = process.argv.slice(2).filter((value) => !value.startsWith("--"));
const chosen = only.length ? cases.filter(({ id }) => only.includes(id)) : cases;
const results: ({ id: string; rule: string; seconds: number } & Outcome)[] = [];
try {
  await startWorkers();
  for (const { id, rule, run } of chosen) {
    const began = Date.now();
    google.sendFaults = [];
    const outcome = await run().catch((error: unknown): Outcome => ({ observed: { error: error instanceof Error ? error.message : "unknown" }, passed: false }));
    results.push({ id, rule, ...outcome, seconds: Math.round((Date.now() - began) / 100) / 10 });
    console.log(`${outcome.passed ? "PASS" : "FAIL"} ${id} ${JSON.stringify(outcome.observed)}`);
  }
} finally {
  await killWorkers();
  await (await queueClient()).stop({ graceful: false });
  if (users.length) await pool.query('delete from "user" where id = any($1)', [users]);
  await pool.end();
  await google.stop();
}
const firsts = new Map<string, number>();
for (const mail of google.mail) if (mail.labels.includes("SENT") && !mail.headers["in-reply-to"]) firsts.set(mail.headers.to ?? "", (firsts.get(mail.headers.to ?? "") ?? 0) + 1);
const summary = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? { count: sorted.length, medianSeconds: Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0), longestSeconds: Math.round(sorted.at(-1) ?? 0) } : null;
};
const report = {
  ranAt: new Date().toISOString(), node: process.version, google: "local HTTP stand-in; no request left this computer",
  passed: results.filter(({ passed }) => passed).length, total: results.length,
  firstEmails: { people: firsts.size, mostPerPerson: Math.max(0, ...firsts.values()) },
  answerToCancellation: { reply: summary(latency.reply), bounce: summary(latency.bounce), limitSeconds: 300 }, results,
};
if (!only.length) await writeFile(fileURLToPath(new URL("./results.json", import.meta.url)), JSON.stringify(report, null, 2) + "\n");
console.log(`${report.passed} of ${report.total} passed; most first emails to one person: ${report.firstEmails.mostPerPerson}`);
if (report.passed !== report.total || report.firstEmails.mostPerPerson > 1) process.exitCode = 1;
