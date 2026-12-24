import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import { account, user } from "./auth";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
};

export const workflowType = pgEnum("workflow_type", [
  "preference_learning",
  "outreach",
  "application",
]);

export const workflowStatus = pgEnum("workflow_status", [
  "draft",
  "running",
  "waiting_approval",
  "completed",
  "failed",
  "cancelled",
]);

export const approvalStatus = pgEnum("approval_status", [
  "pending",
  "approved",
  "rejected",
  "edited",
  "expired",
]);

export const sourceType = pgEnum("source_type", [
  "company_official",
  "job_board",
  "email_finder",
  "user_cv",
  "user_portfolio",
  "other",
]);

export const verificationStatus = pgEnum("verification_status", [
  "unverified",
  "verified",
  "risky",
  "invalid",
]);

export const campaignStatus = pgEnum("campaign_status", [
  "draft",
  "waiting_approval",
  "active",
  "paused",
  "completed",
  "cancelled",
  "failed",
]);

export const messageKind = pgEnum("message_kind", ["initial", "follow_up"]);

export const messageStatus = pgEnum("message_status", [
  "draft",
  "waiting_approval",
  "queued",
  // Claimed by a worker: the provider call may be in flight.
  "sending",
  "sent",
  // The provider never confirmed. Never retried automatically.
  "outcome_unknown",
  "failed",
  "cancelled",
  "skipped",
]);

export const researchStatus = pgEnum("research_status", ["queued", "reading", "checking", "ready", "failed"]);

export const atsProvider = pgEnum("ats_provider", ["greenhouse", "lever"]);

export const applicationStatus = pgEnum("application_status", [
  "draft",
  // A worker is filling the real form without sending it.
  "preparing",
  "ready_for_preview",
  // Approved and waiting for a worker.
  "queued",
  // Claimed by a worker: the employer form may already have been posted.
  "submitting",
  "submitted",
  // No confirmation page was recognised. Never retried automatically.
  "outcome_unknown",
  "failed",
  "cancelled",
  "needs_user",
]);

export const candidateProfiles = pgTable(
  "candidate_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    headline: text("headline"),
    summary: text("summary"),
    location: text("location"),
    profileData: jsonb("profile_data").$type<Record<string, unknown>>().default({}).notNull(),
    consentVersion: text("consent_version"),
    consentedAt: timestamp("consented_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("candidate_profiles_user_unique").on(table.userId),
  ],
).enableRLS();

export const portfolioRecords = pgTable(
  "portfolio_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    candidateProfileId: uuid("candidate_profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    organization: text("organization"),
    description: text("description"),
    url: text("url"),
    evidenceData: jsonb("evidence_data").$type<Record<string, unknown>>().default({}).notNull(),
    userApproved: boolean("user_approved").default(false).notNull(),
    ...timestamps,
  },
  (table) => [
    index("portfolio_records_candidate_idx").on(table.candidateProfileId),
  ],
).enableRLS();

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    normalizedDomain: text("normalized_domain"),
    websiteUrl: text("website_url"),
    careersUrl: text("careers_url"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("companies_normalized_domain_unique").on(table.normalizedDomain),
  ],
).enableRLS();

/** A public Greenhouse or Lever board that the worker reads. Shared by everyone. */
export const jobBoards = pgTable(
  "job_boards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: atsProvider("provider").notNull(),
    // Lever hosts European customers on separate servers.
    region: text("region").default("global").notNull(),
    slug: text("slug").notNull(),
    company: text("company").notNull(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    addedByUserId: text("added_by_user_id").references(() => user.id, { onDelete: "set null" }),
    enabled: boolean("enabled").default(true).notNull(),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastSucceededAt: timestamp("last_succeeded_at", { withTimezone: true }),
    // ok, not_found or unavailable.
    lastStatus: text("last_status"),
    failureCount: integer("failure_count").default(0).notNull(),
    openJobs: integer("open_jobs").default(0).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("job_boards_provider_region_slug_unique").on(table.provider, table.region, table.slug),
    index("job_boards_added_by_idx").on(table.addedByUserId),
  ],
).enableRLS();

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    source: text("source").notNull(),
    sourceJobId: text("source_job_id").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    boardId: uuid("board_id").references(() => jobBoards.id, { onDelete: "set null" }),
    // Copied from the current version so lists and search stay fast.
    currentVersionId: uuid("current_version_id").references((): AnyPgColumn => jobVersions.id, { onDelete: "set null" }),
    title: text("title"),
    companyName: text("company_name"),
    location: text("location"),
    searchText: text("search_text"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("jobs_source_external_unique").on(table.source, table.sourceJobId),
    index("jobs_company_idx").on(table.companyId),
    index("jobs_active_idx").on(table.isActive),
    index("jobs_board_idx").on(table.boardId),
    index("jobs_current_version_idx").on(table.currentVersionId),
  ],
).enableRLS();

export const jobVersions = pgTable(
  "job_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
    contentHash: text("content_hash").notNull(),
    rawContent: text("raw_content").notNull(),
    normalized: jsonb("normalized").$type<Record<string, unknown>>().default({}).notNull(),
    extractionVersion: text("extraction_version"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("job_versions_job_hash_unique").on(table.jobId, table.contentHash),
    index("job_versions_job_fetched_idx").on(table.jobId, table.fetchedAt),
  ],
).enableRLS();

/** Multilingual text embedding of one job version, used for the starting rank. */
export const jobEmbeddings = pgTable(
  "job_embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobVersionId: uuid("job_version_id")
      .notNull()
      .references(() => jobVersions.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    embedding: real("embedding").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("job_embeddings_version_model_unique").on(table.jobVersionId, table.model),
  ],
).enableRLS();

export const sourceSnapshots = pgTable(
  "source_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    type: sourceType("type").notNull(),
    url: text("url").notNull(),
    title: text("title"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
    contentHash: text("content_hash").notNull(),
    content: text("content").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("source_snapshots_url_hash_unique").on(table.url, table.contentHash),
    index("source_snapshots_company_idx").on(table.companyId),
    index("source_snapshots_job_idx").on(table.jobId),
  ],
).enableRLS();

export const evidenceChunks = pgTable(
  "evidence_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceSnapshotId: uuid("source_snapshot_id")
      .notNull()
      .references(() => sourceSnapshots.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    text: text("text").notNull(),
    contentHash: text("content_hash").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("evidence_chunks_snapshot_ordinal_unique").on(table.sourceSnapshotId, table.ordinal),
    index("evidence_chunks_hash_idx").on(table.contentHash),
  ],
).enableRLS();

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Discovered contacts are personal data and belong to one user.
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title"),
    email: text("email"),
    profileUrl: text("profile_url"),
    discoverySource: text("discovery_source"),
    sourceUrl: text("source_url"),
    // KVKK retention: the worker deletes finder contacts after this time.
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("contacts_company_idx").on(table.companyId),
    uniqueIndex("contacts_user_company_email_unique").on(table.userId, table.companyId, table.email),
    index("contacts_expires_idx").on(table.expiresAt),
  ],
).enableRLS();

export const contactVerifications = pgTable(
  "contact_verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    status: verificationStatus("status").default("unverified").notNull(),
    confidence: numeric("confidence", { precision: 5, scale: 4 }),
    checkedAt: timestamp("checked_at", { withTimezone: true }).defaultNow().notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("contact_verifications_contact_idx").on(table.contactId),
  ],
).enableRLS();

export const workflows = pgTable(
  "workflows",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: workflowType("type").notNull(),
    status: workflowStatus("status").default("draft").notNull(),
    state: jsonb("state").$type<Record<string, unknown>>().default({}).notNull(),
    error: jsonb("error").$type<Record<string, unknown> | null>(),
    version: integer("version").default(1).notNull(),
    ...timestamps,
  },
  (table) => [
    index("workflows_user_status_idx").on(table.userId, table.status),
    index("workflows_type_idx").on(table.type),
  ],
).enableRLS();

export const approvals = pgTable(
  "approvals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    actionType: text("action_type").notNull(),
    status: approvalStatus("status").default("pending").notNull(),
    payloadHash: text("payload_hash").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    decisionPayload: jsonb("decision_payload").$type<Record<string, unknown> | null>(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("approvals_workflow_idx").on(table.workflowId),
    index("approvals_user_status_idx").on(table.userId, table.status),
  ],
).enableRLS();

export const preferenceStates = pgTable(
  "preference_states",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    candidateProfileId: uuid("candidate_profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    modelVersion: text("model_version").notNull(),
    round: integer("round").default(0).notNull(),
    weights: jsonb("weights").$type<Record<string, number>>().default({}).notNull(),
    posterior: jsonb("posterior").$type<Record<string, unknown>>().default({}).notNull(),
    lastInformationGain: numeric("last_information_gain", { precision: 12, scale: 8 }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("preference_states_candidate_unique").on(table.candidateProfileId),
  ],
).enableRLS();

export const preferenceResponses = pgTable(
  "preference_responses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    candidateProfileId: uuid("candidate_profile_id")
      .notNull()
      .references(() => candidateProfiles.id, { onDelete: "cascade" }),
    workflowId: uuid("workflow_id").references(() => workflows.id, { onDelete: "set null" }),
    round: integer("round").notNull(),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    structuredEvidence: jsonb("structured_evidence").$type<Record<string, unknown>>().default({}).notNull(),
    expectedInformationGain: numeric("expected_information_gain", { precision: 12, scale: 8 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("preference_responses_candidate_round_unique").on(table.candidateProfileId, table.round),
    index("preference_responses_workflow_idx").on(table.workflowId),
  ],
).enableRLS();

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workflowId: uuid("workflow_id").references(() => workflows.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    status: campaignStatus("status").default("draft").notNull(),
    dailyLimit: integer("daily_limit").default(20).notNull(),
    followUpEnabled: boolean("follow_up_enabled").default(true).notNull(),
    followUpConfig: jsonb("follow_up_config").$type<Record<string, unknown>>().default({}).notNull(),
    // The approval whose payload hash covers every message and the follow-up plan.
    approvalId: uuid("approval_id").references(() => approvals.id),
    senderEmail: text("sender_email"),
    // Why the campaign paused or stopped by itself, such as gmail_reconnect.
    stopReason: text("stop_reason"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("campaigns_user_status_idx").on(table.userId, table.status),
  ],
).enableRLS();

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    kind: messageKind("kind").notNull(),
    sequence: integer("sequence").default(0).notNull(),
    status: messageStatus("status").default("draft").notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    providerMessageId: text("provider_message_id"),
    providerThreadId: text("provider_thread_id"),
    // Set while a send may have reached the provider; cleared only when it certainly did not.
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    attempts: integer("attempts").default(0).notNull(),
    // Why a pending message will never be sent: reply, bounce, suppressed, user.
    stopReason: text("stop_reason"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    failureCode: text("failure_code"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("messages_idempotency_unique").on(table.idempotencyKey),
    uniqueIndex("messages_campaign_contact_sequence_unique").on(table.campaignId, table.contactId, table.sequence),
    index("messages_campaign_status_idx").on(table.campaignId, table.status),
    index("messages_provider_id_idx").on(table.providerMessageId),
    index("messages_due_idx").on(table.status, table.scheduledAt),
    index("messages_provider_thread_idx").on(table.providerThreadId),
    // One first email per person, across every campaign. An unknown outcome also blocks another.
    uniqueIndex("messages_contact_initial_claim_unique").on(table.contactId)
      .where(sql`${table.kind} = 'initial' and ${table.claimedAt} is not null`),
  ],
).enableRLS();

/** The Google account a user sends from. Tokens stay in the encrypted account row. */
export const gmailConnections = pgTable("gmail_connections", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  accountRowId: text("account_row_id").notNull().references(() => account.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  // Gmail history position: only changes after it are read.
  historyId: text("history_id"),
  reconnectRequired: boolean("reconnect_required").default(false).notNull(),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  ...timestamps,
}).enableRLS();

/** Addresses this user must never email again: opt-outs, bounces and manual blocks. */
export const suppressions = pgTable(
  "suppressions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Lowercased address.
    email: text("email").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("suppressions_user_email_unique").on(table.userId, table.email),
  ],
).enableRLS();

export const messageClaims = pgTable(
  "message_claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    claimText: text("claim_text").notNull(),
    evidenceChunkId: uuid("evidence_chunk_id").references(() => evidenceChunks.id, { onDelete: "restrict" }),
    // Deleting a profile must not be blocked by a draft that quoted it.
    portfolioRecordId: uuid("portfolio_record_id").references(() => portfolioRecords.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("message_claims_message_idx").on(table.messageId),
    check(
      "message_claims_exactly_one_support",
      sql`num_nonnulls(${table.evidenceChunkId}, ${table.portfolioRecordId}) = 1`,
    ),
  ],
).enableRLS();

/** One person's reading of a company's public pages. Written only by the server. */
export const companyResearch = pgTable(
  "company_research",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    website: text("website").notNull(),
    roleTitle: text("role_title"),
    status: researchStatus("status").default("queued").notNull(),
    // A closed label explaining a failed or partial result.
    problem: text("problem"),
    pages: jsonb("pages").$type<ResearchPage[]>().default([]).notNull(),
    claims: jsonb("claims").$type<ResearchClaim[]>().default([]).notNull(),
    channels: jsonb("channels").$type<ResearchChannel[]>().default([]).notNull(),
    ...timestamps,
  },
  (table) => [
    index("company_research_user_created_idx").on(table.userId, table.createdAt),
  ],
).enableRLS();

export type ResearchPage = { snapshotId: string; url: string; kind: string; title: string; readAt: string };
export type ResearchClaim = { id: string; text: string; quote: string; evidenceChunkId: string; url: string; readAt: string };
export type ResearchChannel = { label: string; url: string; foundOn: string };
/** Quotes are kept with the draft, so the person sees exactly what a sentence was checked against. */
export type DraftSource =
  | { kind: "company"; evidenceChunkId: string; quote: string }
  | { kind: "candidate"; portfolioRecordId: string; quote: string };
export type DraftSentence = { text: string; sources: DraftSource[] };
export type RemovedSentence = { text: string; reason: string };

/** A checked email that is not part of a campaign yet. Goes away with its contact. */
export const outreachDrafts = pgTable(
  "outreach_drafts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => companyResearch.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    language: text("language").$type<"en" | "tr">().notNull(),
    tone: text("tone").notNull(),
    length: text("length").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    // Changes with every save, so a stale tab cannot save old wording.
    revision: uuid("revision").defaultRandom().notNull(),
    sentences: jsonb("sentences").$type<DraftSentence[]>().default([]).notNull(),
    removed: jsonb("removed").$type<RemovedSentence[]>().default([]).notNull(),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("outreach_drafts_research_contact_unique").on(table.researchId, table.contactId),
    index("outreach_drafts_contact_idx").on(table.contactId),
  ],
).enableRLS();

export const applications = pgTable(
  "applications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workflowId: uuid("workflow_id").references(() => workflows.id, { onDelete: "set null" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "restrict" }),
    provider: atsProvider("provider").notNull(),
    status: applicationStatus("status").default("draft").notNull(),
    formSnapshot: jsonb("form_snapshot").$type<Record<string, unknown>>().default({}).notNull(),
    mappedFields: jsonb("mapped_fields").$type<Record<string, unknown>>().default({}).notNull(),
    requiredFieldAccuracy: numeric("required_field_accuracy", { precision: 5, scale: 4 }),
    // The approval whose payload hash covers the exact answers and form version.
    approvalId: uuid("approval_id").references(() => approvals.id),
    formHash: text("form_hash"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    // Why control went back to the person (captcha, login, form_changed) or why a step
    // failed before anything was sent. Closed labels only.
    handoffReason: text("handoff_reason"),
    confirmationText: text("confirmation_text"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    // One live submission per person and job. An unknown outcome also blocks a retry.
    uniqueIndex("applications_user_job_submission_unique").on(table.userId, table.jobId)
      .where(sql`${table.claimedAt} is not null`),
    index("applications_user_status_idx").on(table.userId, table.status),
    index("applications_job_idx").on(table.jobId),
  ],
).enableRLS();

/** The filled form as the browser showed it. Personal data, so it lives and dies with the application. */
export const applicationScreenshots = pgTable("application_screenshots", {
  applicationId: uuid("application_id").primaryKey().references(() => applications.id, { onDelete: "cascade" }),
  revision: uuid("revision").defaultRandom().notNull(),
  bytes: bytea("bytes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("application_screenshots_size", sql`octet_length(${table.bytes}) BETWEEN 1 AND 5242880`),
]).enableRLS();

/** An answer the person approved for reuse when another form asks the same question. */
export const savedAnswers = pgTable("saved_answers", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  // Normalized question text, so spacing and case do not matter.
  questionKey: text("question_key").notNull(),
  question: text("question").notNull(),
  answer: jsonb("answer").$type<string | string[]>().notNull(),
  // Where it was first given. Personal answers are only suggested, never reused silently.
  company: text("company"),
  approvedAt: timestamp("approved_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("saved_answers_user_question_unique").on(table.userId, table.questionKey),
]).enableRLS();

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    workflowId: uuid("workflow_id").references(() => workflows.id, { onDelete: "set null" }),
    requestId: text("request_id"),
    eventType: text("event_type").notNull(),
    outcome: text("outcome").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("audit_events_user_created_idx").on(table.userId, table.createdAt),
    index("audit_events_workflow_created_idx").on(table.workflowId, table.createdAt),
    index("audit_events_request_idx").on(table.requestId),
  ],
).enableRLS();
