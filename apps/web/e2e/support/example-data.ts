import { createHash, randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import type pg from "pg";

import { emptyPrepared, type Prepared } from "../../server/applications/record";
import type { FormField, FormSnapshot } from "../../server/applications/form";
import * as schema from "../../server/db/schema";
import { approvedProfileText } from "../../server/jobs/profile-text";
import { hashPayload } from "../../server/security/payload-hash";

const minutes = (now: Date, count: number) => new Date(now.getTime() + count * 60_000);
const days = (now: Date, count: number) => minutes(now, count * 1_440);

/**
 * One person in the middle of a job search: something on every screen, and at
 * least one of each state that needs attention. People and companies are invented.
 */
export async function addExampleData(pool: pg.Pool, userId: string, now: Date) {
  const db = drizzle({ client: pool, schema });
  // Jobs and companies are shared by everyone, so they stay behind when an earlier example person is removed.
  await pool.query("delete from jobs where source_job_id like 'examplerobotics:%'");
  await pool.query("delete from job_boards where slug = 'examplerobotics'");
  await pool.query("delete from source_snapshots where url like 'https://robotics.example.com/%'");
  await pool.query("delete from companies where normalized_domain in ('robotics.example.com', 'ovens.example.com')");
  const at = (time: Date) => ({ createdAt: time, updatedAt: time });

  const [profile] = await db.insert(schema.candidateProfiles).values({
    userId, headline: "Backend developer", location: "Istanbul", ...at(days(now, -20)),
  }).returning();
  const [fact] = await db.insert(schema.portfolioRecords).values([{
    candidateProfileId: profile!.id, kind: "project", title: "Job queue in TypeScript", organization: "University project",
    description: "Built a job queue in TypeScript and PostgreSQL.", userApproved: true, ...at(days(now, -20)),
    evidenceData: { source: "cv", quote: "Built a job queue in TypeScript and PostgreSQL." },
  }, ...([
    ["experience", "Work experience", "Backend Developer, Example Studio (Jul 2028 – Present)", "Backend Developer, Example Studio … Jul 2028 – Present"],
    ["skill", "Skills", "TypeScript, Node.js, PostgreSQL, Docker", "TypeScript, Node.js, PostgreSQL, Docker"],
    ["education", "Education", "BSc Computer Engineering, Example University (2024 – 2028)", "BSc Computer Engineering, Example University … 2024 – 2028"],
  ] as const).map(([kind, title, description, quote], index) => ({
    candidateProfileId: profile!.id, kind, title, description, userApproved: true, evidenceData: { source: "cv", quote }, ...at(new Date(days(now, -20).getTime() + (index + 1) * 1_000)),
  }))]).returning();

  const [robotics] = await db.insert(schema.companies).values([
    { name: "Example Robotics", normalizedDomain: "robotics.example.com", websiteUrl: "https://robotics.example.com", ...at(days(now, -9)) },
    { name: "Example Ovens", normalizedDomain: "ovens.example.com", websiteUrl: "https://ovens.example.com", ...at(days(now, -9)) },
  ]).returning();

  // Jobs, newest first.
  const openings = [
    ["Backend Engineer, Scheduling", "Example Robotics", "Istanbul, Türkiye"], ["Platform Engineer", "Example Ovens", "Remote, Europe"],
    ["Graduate Software Engineer", "Example Robotics", "Berlin, Germany"], ["Data Engineer, Analytics and Business Reporting", "Example Ovens", "Izmir, Türkiye"],
  ] as const;
  const [board] = await db.insert(schema.jobBoards).values({
    provider: "greenhouse", slug: "examplerobotics", company: "Example Robotics", companyId: robotics!.id, addedByUserId: userId,
    lastCheckedAt: minutes(now, -40), lastSucceededAt: minutes(now, -40), lastStatus: "ok", openJobs: openings.length, ...at(days(now, -9)),
  }).returning();
  const jobIds: string[] = [];
  for (const [index, [title, companyName, location]] of openings.entries()) {
    const seen = days(now, -index - 1);
    const url = `https://job-boards.greenhouse.io/examplerobotics/jobs/${41_000 + index}`;
    const description = "You will build the services that plan work for our machines. You know TypeScript or a similar language, and you are comfortable with PostgreSQL.";
    const [job] = await db.insert(schema.jobs).values({
      source: "greenhouse", sourceJobId: `examplerobotics:${41_000 + index}`, canonicalUrl: url, boardId: board!.id, companyId: robotics!.id,
      title, companyName, location, searchText: `${title} ${companyName} ${location}`, postedAt: seen, firstSeenAt: seen, lastSeenAt: minutes(now, -40), ...at(seen),
    }).returning();
    const normalized = { company: companyName, title, location, department: "Engineering", team: null, commitment: "Full-time", workplaceType: null, description, sourceEndpoint: url };
    const raw = JSON.stringify(normalized);
    const [version] = await db.insert(schema.jobVersions).values({
      jobId: job!.id, fetchedAt: seen, contentHash: createHash("sha256").update(raw).digest("hex"), rawContent: raw, normalized, extractionVersion: "example",
    }).returning();
    await pool.query("update jobs set current_version_id = $1 where id = $2", [version!.id, job!.id]);
    jobIds.push(job!.id);
  }
  // The worker compares the profile with the jobs when it can. Here that is already done, so the page does not change later.
  const text = await approvedProfileText(db, profile!.id);
  await db.insert(schema.profileEmbeddings).values({ candidateProfileId: profile!.id, model: "example", textHash: text!.hash, embedding: [1, 0], ...at(days(now, -1)) });
  await db.insert(schema.profileMatches).values(jobIds.map((jobId, index) => ({ candidateProfileId: profile!.id, jobId, score: .9 - index * .1 })));

  // Applications: one to check, one sent, one waiting for the person.
  const field = (key: string, label: string, given: Partial<FormField> = {}): FormField => ({ key, label, kind: "text", required: true, section: "main", ...given });
  const fields = [
    field("first_name", "First name"), field("last_name", "Last name"), field("email", "Email", { kind: "email" }), field("phone", "Phone", { kind: "phone", required: false }),
    field("question_1", "Why do you want to work on scheduling software?", { kind: "textarea" }),
    field("question_2", "Will you need a visa to work in Türkiye?", { kind: "select", options: ["Yes", "No"] }),
  ];
  const prepared: Prepared = {
    ...emptyPrepared(true), resume: { revision: randomUUID(), filename: "ada-example-cv.pdf" }, resumeAttached: true,
    answers: {
      first_name: { value: "Ada", source: { kind: "profile", label: "First name" } }, last_name: { value: "Example", source: { kind: "profile", label: "Last name" } },
      email: { value: "ada@example.com", source: { kind: "profile", label: "Email" } }, phone: { value: "+90 555 000 00 00", source: { kind: "profile", label: "Phone" } },
      question_1: { value: "I built a job queue in TypeScript and PostgreSQL at university, and I would like to work on the same problem for real machines.", source: { kind: "draft", quotes: [{ label: "Job queue in TypeScript", quote: "Built a job queue in TypeScript and PostgreSQL." }] } },
    },
  };
  const snapshot = (index: number): FormSnapshot => ({
    adapter: "greenhouse-v1", title: openings[index]![0], company: openings[index]![1], location: openings[index]![2],
    url: `https://job-boards.greenhouse.io/examplerobotics/jobs/${41_000 + index}`, fields, openHash: "a".repeat(64), filledHash: "b".repeat(64), captcha: false,
  });
  const answered = { ...prepared, answers: { ...prepared.answers, question_2: { value: "No", source: { kind: "person" as const } } } };
  const made = await db.insert(schema.applications).values([
    { status: "ready_for_preview" as const, index: 0, mapped: prepared, updated: minutes(now, -25) },
    { status: "submitted" as const, index: 2, mapped: answered, updated: days(now, -2), confirmationText: "Thank you for applying.", submittedAt: days(now, -2), claimedAt: days(now, -2) },
    { status: "needs_user" as const, index: 3, mapped: prepared, updated: days(now, -3), handoffReason: "captcha" },
  ].map(({ index, mapped, updated, ...row }) => ({
    ...row, userId, jobId: jobIds[index]!, provider: "greenhouse" as const, formSnapshot: snapshot(index), mappedFields: mapped, formHash: "b".repeat(64), ...at(updated),
  }))).returning();
  await db.insert(schema.savedAnswers).values([
    { userId, questionKey: "how did you hear about us", question: "How did you hear about us?", answer: "Your careers page", company: "Example Robotics", approvedAt: days(now, -2) },
    { userId, questionKey: "when can you start", question: "When can you start?", answer: "One month after an offer", company: "Example Ovens", approvedAt: days(now, -3) },
  ]);

  // Company research, with a checked fact, two people and a draft.
  const page = "https://robotics.example.com/engineering";
  const quote = "We build our scheduling service in TypeScript and PostgreSQL.";
  const [source] = await db.insert(schema.sourceSnapshots).values({
    companyId: robotics!.id, type: "company_official", url: page, title: "Engineering at Example Robotics", contentHash: "c".repeat(64), content: quote, fetchedAt: days(now, -1), ...at(days(now, -1)),
  }).returning();
  const [chunk] = await db.insert(schema.evidenceChunks).values({ sourceSnapshotId: source!.id, ordinal: 0, text: quote, contentHash: "d".repeat(64), createdAt: days(now, -1) }).returning();
  const readAt = days(now, -1).toISOString();
  const [research] = await db.insert(schema.companyResearch).values({
    userId, companyId: robotics!.id, jobId: jobIds[0]!, website: "https://robotics.example.com", roleTitle: openings[0][0], status: "ready",
    pages: [{ snapshotId: source!.id, url: page, kind: "engineering", title: "Engineering at Example Robotics", readAt }],
    claims: [{ id: randomUUID(), text: "Example Robotics builds its scheduling service in TypeScript and PostgreSQL.", quote, evidenceChunkId: chunk!.id, url: page, readAt }],
    channels: [{ label: "Careers page", url: "https://robotics.example.com/careers", foundOn: page }], ...at(days(now, -1)),
  }).returning();
  const people = await db.insert(schema.contacts).values([
    ["Deniz Example", "Engineering manager", "deniz@robotics.example.com"], ["Robin Example", "Recruiter", "robin@robotics.example.com"], ["Kai Example", "Head of Platform", "kai@robotics.example.com"],
  ].map(([name, title, email], index) => ({
    userId, companyId: robotics!.id, name: name!, title: title!, email: email!, discoverySource: "company page", sourceUrl: "https://robotics.example.com/team",
    expiresAt: days(now, 89), ...at(minutes(days(now, -1), index)),
  }))).returning();
  await db.insert(schema.contactVerifications).values(people.map(({ id }, index) => ({
    contactId: id, provider: "hunter", status: index === 1 ? "risky" as const : "verified" as const, confidence: index === 1 ? "0.6100" : "0.9700", checkedAt: days(now, -1), createdAt: days(now, -1),
  })));
  const claim = "Your engineering page says you build your scheduling service in TypeScript and PostgreSQL.";
  const own = "I built a job queue with the same tools at university.";
  const body = (name: string) => `Hello ${name},\n\n${claim} ${own} Could I ask you two questions about the team?\n\nKind regards,\nAda Example`;
  const subject = "Backend role at Example Robotics";
  await db.insert(schema.outreachDrafts).values({
    researchId: research!.id, contactId: people[0]!.id, language: "en", tone: "direct", length: "short", subject, body: body("Deniz"),
    sentences: [{ text: claim, sources: [{ kind: "company", evidenceChunkId: chunk!.id, quote }] }, { text: own, sources: [{ kind: "candidate", portfolioRecordId: fact!.id, quote: "Built a job queue in TypeScript and PostgreSQL." }] }],
    removed: [{ text: "You are the market leader in Europe.", reason: "unsupported" }], ...at(minutes(now, -90)),
  });

  // Campaigns: a draft, and one that is running with a reply.
  const campaign = async (name: string, status: "draft" | "active", contacts: typeof people, created: Date) => {
    const [workflow] = await db.insert(schema.workflows).values({ userId, type: "outreach", status: status === "active" ? "running" : "draft", ...at(created) }).returning();
    const payload = { name };
    const [approval] = status === "active" ? await db.insert(schema.approvals).values({
      workflowId: workflow!.id, userId, actionType: "outreach.campaign.v1", status: "approved", payload, payloadHash: hashPayload(payload), decidedAt: created, expiresAt: days(now, 28), ...at(created),
    }).returning() : [];
    const [row] = await db.insert(schema.campaigns).values({
      userId, workflowId: workflow!.id, name, status, approvalId: approval?.id, followUpEnabled: false, senderEmail: status === "active" ? "ada@example.com" : null, startedAt: status === "active" ? created : null, ...at(created),
    }).returning();
    const messages = await db.insert(schema.messages).values(contacts.map((contact, index) => {
      const sent = status === "active" && index === 0;
      return {
        campaignId: row!.id, contactId: contact.id, kind: "initial" as const, recipient: contact.email!, subject, body: body(contact.name.split(" ")[0]!), idempotencyKey: randomUUID(),
        status: sent ? "sent" as const : status === "active" ? "queued" as const : "draft" as const,
        ...(sent ? { claimedAt: created, sentAt: minutes(created, 5), repliedAt: minutes(days(created, 1), 40), providerMessageId: "example-1", providerThreadId: "example-1", attempts: 1 } : {}),
        ...(status === "active" && !sent ? { scheduledAt: days(now, 1) } : {}), ...at(minutes(created, index)),
      };
    })).returning();
    await db.insert(schema.messageClaims).values(messages.map(({ id }) => ({ messageId: id, claimText: claim, evidenceChunkId: chunk!.id })));
    return { id: row!.id, messageIds: messages.map(({ id }) => id) };
  };
  const running = await campaign("Example Robotics, platform team", "active", [people[2]!, people[1]!], days(now, -4));
  const draft = await campaign("Example Robotics, engineering", "draft", [people[0]!], minutes(now, -60));

  await db.insert(schema.auditEvents).values([
    ["outreach.draft.added_to_campaign", "success", { campaignId: draft.id, contactId: people[0]!.id }, minutes(now, -60)],
    ["application.prepared", "success", { applicationId: made[0]!.id }, minutes(now, -25)],
    ["outreach.message.reply", "success", { campaignId: running.id, messageId: running.messageIds[0] }, minutes(days(now, -3), 40)],
    ["application.submit_finished", "success", { applicationId: made[1]!.id }, days(now, -2)],
    ["research.started", "success", { researchId: research!.id }, days(now, -1)],
    ["application.prepared", "failure", { applicationId: made[2]!.id, reason: "captcha" }, days(now, -3)],
    ["outreach.message.sent", "success", { campaignId: running.id, messageId: running.messageIds[0] }, minutes(days(now, -4), 5)],
    ["outreach.campaign.approved", "success", { campaignId: running.id, emails: 2 }, days(now, -4)],
  ].map(([eventType, outcome, metadata, createdAt]) => ({
    userId, requestId: randomUUID(), eventType: eventType as string, outcome: outcome as string, metadata: metadata as Record<string, unknown>, createdAt: createdAt as Date,
  })));

  // A chat with every kind of answer: jobs, a form to check and emails to approve.
  const [conversation] = await db.insert(schema.conversations).values({ userId, title: "Find backend jobs in Istanbul", ...at(minutes(now, -20)) }).returning();
  const chatTurns = [
    ["Find backend jobs in Istanbul", "These fit best. The first one matches your **TypeScript and PostgreSQL** project.", "search_jobs", "Found 4 jobs, showing the best 3",
      { type: "jobs", total: 4, href: "/account/jobs", jobs: openings.slice(0, 3).map(([title, company, location], index) => ({ id: jobIds[index]!, title, company, location, facts: "", reason: index === 0 ? "Close to your approved profile" : null, closed: false })) }],
    ["Apply to the scheduling one", "The form is filled in. One question is yours to answer: whether you need a visa.", "prepare_application", `Filled in the form for ${openings[0][0]} at ${openings[0][1]}`, { type: "application", id: made[0]!.id }],
    ["Write to their engineering manager too", "The email is ready. Every fact about the company links to the page it came from.", "show_campaign", "Checked the campaign Example Robotics, engineering", { type: "campaign", id: draft.id }],
  ] as const;
  const turns = await db.insert(schema.conversationTurns).values(chatTurns.map(([message, reply], position) => ({
    conversationId: conversation!.id, position, message, reply, status: "done" as const, createdAt: minutes(now, position * 2 - 26), finishedAt: minutes(now, position * 2 - 25),
  }))).returning();
  await db.insert(schema.conversationSteps).values(chatTurns.map(([, , tool, label, card], index) => ({
    turnId: turns[index]!.id, position: 0, callId: "example", tool, label, status: "done" as const, shown: { card }, output: {}, createdAt: minutes(now, index * 2 - 26), finishedAt: minutes(now, index * 2 - 25),
  })));

  return { applicationId: made[0]!.id, sentApplicationId: made[1]!.id, waitingApplicationId: made[2]!.id, researchId: research!.id, draftCampaignId: draft.id, runningCampaignId: running.id, conversationId: conversation!.id };
}
