import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";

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
  "sent",
  "failed",
  "cancelled",
  "skipped",
]);

export const atsProvider = pgEnum("ats_provider", ["greenhouse", "lever"]);

export const applicationStatus = pgEnum("application_status", [
  "draft",
  "ready_for_preview",
  "waiting_approval",
  "dry_run_complete",
  "submitted",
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
);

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
);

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
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    source: text("source").notNull(),
    sourceJobId: text("source_job_id").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("jobs_source_external_unique").on(table.source, table.sourceJobId),
    index("jobs_company_idx").on(table.companyId),
    index("jobs_active_idx").on(table.isActive),
  ],
);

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
);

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
);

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
);

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title"),
    email: text("email"),
    profileUrl: text("profile_url"),
    discoverySource: text("discovery_source"),
    ...timestamps,
  },
  (table) => [
    index("contacts_company_idx").on(table.companyId),
    uniqueIndex("contacts_company_email_unique").on(table.companyId, table.email),
  ],
);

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
);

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
);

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
);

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
);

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
);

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
    ...timestamps,
  },
  (table) => [
    index("campaigns_user_status_idx").on(table.userId, table.status),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "restrict" }),
    kind: messageKind("kind").notNull(),
    sequence: integer("sequence").default(0).notNull(),
    status: messageStatus("status").default("draft").notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    providerMessageId: text("provider_message_id"),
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
  ],
);

export const messageClaims = pgTable(
  "message_claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    claimText: text("claim_text").notNull(),
    evidenceChunkId: uuid("evidence_chunk_id").references(() => evidenceChunks.id, { onDelete: "restrict" }),
    portfolioRecordId: uuid("portfolio_record_id").references(() => portfolioRecords.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("message_claims_message_idx").on(table.messageId),
    check(
      "message_claims_exactly_one_support",
      sql`num_nonnulls(${table.evidenceChunkId}, ${table.portfolioRecordId}) = 1`,
    ),
  ],
);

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
    dryRun: boolean("dry_run").default(true).notNull(),
    formSnapshot: jsonb("form_snapshot").$type<Record<string, unknown>>().default({}).notNull(),
    mappedFields: jsonb("mapped_fields").$type<Record<string, unknown>>().default({}).notNull(),
    requiredFieldAccuracy: numeric("required_field_accuracy", { precision: 5, scale: 4 }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("applications_user_status_idx").on(table.userId, table.status),
    index("applications_job_idx").on(table.jobId),
  ],
);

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
);
