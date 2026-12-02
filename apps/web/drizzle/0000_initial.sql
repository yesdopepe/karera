CREATE TYPE "workflow_type" AS ENUM ('preference_learning', 'outreach', 'application');
CREATE TYPE "workflow_status" AS ENUM ('draft', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled');
CREATE TYPE "approval_status" AS ENUM ('pending', 'approved', 'rejected', 'edited', 'expired');
CREATE TYPE "source_type" AS ENUM ('company_official', 'job_board', 'email_finder', 'user_cv', 'user_portfolio', 'other');
CREATE TYPE "verification_status" AS ENUM ('unverified', 'verified', 'risky', 'invalid');
CREATE TYPE "campaign_status" AS ENUM ('draft', 'waiting_approval', 'active', 'paused', 'completed', 'cancelled', 'failed');
CREATE TYPE "message_kind" AS ENUM ('initial', 'follow_up');
CREATE TYPE "message_status" AS ENUM ('draft', 'waiting_approval', 'queued', 'sent', 'failed', 'cancelled', 'skipped');
CREATE TYPE "ats_provider" AS ENUM ('greenhouse', 'lever');
CREATE TYPE "application_status" AS ENUM ('draft', 'ready_for_preview', 'waiting_approval', 'dry_run_complete', 'submitted', 'failed', 'cancelled', 'needs_user');

CREATE TABLE "user" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "emailVerified" boolean DEFAULT false NOT NULL,
  "image" text,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "user_email_unique" ON "user" ("email");

CREATE TABLE "session" (
  "id" text PRIMARY KEY NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "token" text NOT NULL,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "session_token_unique" ON "session" ("token");
CREATE INDEX "session_user_id_idx" ON "session" ("userId");
CREATE INDEX "session_expires_at_idx" ON "session" ("expiresAt");

CREATE TABLE "account" (
  "id" text PRIMARY KEY NOT NULL,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "account_provider_account_unique" ON "account" ("providerId", "accountId");
CREATE INDEX "account_user_id_idx" ON "account" ("userId");

CREATE TABLE "verification" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");
CREATE INDEX "verification_expires_at_idx" ON "verification" ("expiresAt");

CREATE TABLE "candidate_profiles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "headline" text,
  "summary" text,
  "location" text,
  "profile_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "consent_version" text,
  "consented_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "candidate_profiles_user_unique" ON "candidate_profiles" ("user_id");

CREATE TABLE "portfolio_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "candidate_profile_id" uuid NOT NULL REFERENCES "candidate_profiles"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "organization" text,
  "description" text,
  "url" text,
  "evidence_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "user_approved" boolean DEFAULT false NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "portfolio_records_candidate_idx" ON "portfolio_records" ("candidate_profile_id");

CREATE TABLE "companies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "normalized_domain" text,
  "website_url" text,
  "careers_url" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "companies_normalized_domain_unique" ON "companies" ("normalized_domain");

CREATE TABLE "jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid REFERENCES "companies"("id") ON DELETE SET NULL,
  "source" text NOT NULL,
  "source_job_id" text NOT NULL,
  "canonical_url" text NOT NULL,
  "first_seen_at" timestamptz DEFAULT now() NOT NULL,
  "last_seen_at" timestamptz DEFAULT now() NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "jobs_source_external_unique" ON "jobs" ("source", "source_job_id");
CREATE INDEX "jobs_company_idx" ON "jobs" ("company_id");
CREATE INDEX "jobs_active_idx" ON "jobs" ("is_active");

CREATE TABLE "job_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "job_id" uuid NOT NULL REFERENCES "jobs"("id") ON DELETE CASCADE,
  "fetched_at" timestamptz DEFAULT now() NOT NULL,
  "content_hash" text NOT NULL,
  "raw_content" text NOT NULL,
  "normalized" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "extraction_version" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "job_versions_job_hash_unique" ON "job_versions" ("job_id", "content_hash");
CREATE INDEX "job_versions_job_fetched_idx" ON "job_versions" ("job_id", "fetched_at");

CREATE TABLE "source_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid REFERENCES "companies"("id") ON DELETE SET NULL,
  "job_id" uuid REFERENCES "jobs"("id") ON DELETE SET NULL,
  "type" "source_type" NOT NULL,
  "url" text NOT NULL,
  "title" text,
  "fetched_at" timestamptz DEFAULT now() NOT NULL,
  "content_hash" text NOT NULL,
  "content" text NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "source_snapshots_url_hash_unique" ON "source_snapshots" ("url", "content_hash");
CREATE INDEX "source_snapshots_company_idx" ON "source_snapshots" ("company_id");
CREATE INDEX "source_snapshots_job_idx" ON "source_snapshots" ("job_id");

CREATE TABLE "evidence_chunks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source_snapshot_id" uuid NOT NULL REFERENCES "source_snapshots"("id") ON DELETE CASCADE,
  "ordinal" integer NOT NULL,
  "text" text NOT NULL,
  "content_hash" text NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "evidence_chunks_snapshot_ordinal_unique" ON "evidence_chunks" ("source_snapshot_id", "ordinal");
CREATE INDEX "evidence_chunks_hash_idx" ON "evidence_chunks" ("content_hash");

CREATE TABLE "contacts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "title" text,
  "email" text,
  "profile_url" text,
  "discovery_source" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "contacts_company_idx" ON "contacts" ("company_id");
CREATE UNIQUE INDEX "contacts_company_email_unique" ON "contacts" ("company_id", "email");

CREATE TABLE "contact_verifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "contact_id" uuid NOT NULL REFERENCES "contacts"("id") ON DELETE CASCADE,
  "provider" text NOT NULL,
  "status" "verification_status" DEFAULT 'unverified' NOT NULL,
  "confidence" numeric(5,4),
  "checked_at" timestamptz DEFAULT now() NOT NULL,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "contact_verifications_contact_idx" ON "contact_verifications" ("contact_id");

CREATE TABLE "workflows" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "type" "workflow_type" NOT NULL,
  "status" "workflow_status" DEFAULT 'draft' NOT NULL,
  "state" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "error" jsonb,
  "version" integer DEFAULT 1 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "workflows_user_status_idx" ON "workflows" ("user_id", "status");
CREATE INDEX "workflows_type_idx" ON "workflows" ("type");

CREATE TABLE "approvals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workflow_id" uuid NOT NULL REFERENCES "workflows"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "action_type" text NOT NULL,
  "status" "approval_status" DEFAULT 'pending' NOT NULL,
  "payload_hash" text NOT NULL,
  "payload" jsonb NOT NULL,
  "decision_payload" jsonb,
  "expires_at" timestamptz,
  "decided_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "approvals_workflow_idx" ON "approvals" ("workflow_id");
CREATE INDEX "approvals_user_status_idx" ON "approvals" ("user_id", "status");

CREATE TABLE "preference_states" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "candidate_profile_id" uuid NOT NULL REFERENCES "candidate_profiles"("id") ON DELETE CASCADE,
  "model_version" text NOT NULL,
  "round" integer DEFAULT 0 NOT NULL,
  "weights" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "posterior" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "last_information_gain" numeric(12,8),
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "preference_states_candidate_unique" ON "preference_states" ("candidate_profile_id");

CREATE TABLE "preference_responses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "candidate_profile_id" uuid NOT NULL REFERENCES "candidate_profiles"("id") ON DELETE CASCADE,
  "workflow_id" uuid REFERENCES "workflows"("id") ON DELETE SET NULL,
  "round" integer NOT NULL,
  "question" text NOT NULL,
  "answer" text NOT NULL,
  "structured_evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "expected_information_gain" numeric(12,8),
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "preference_responses_candidate_round_unique" ON "preference_responses" ("candidate_profile_id", "round");
CREATE INDEX "preference_responses_workflow_idx" ON "preference_responses" ("workflow_id");

CREATE TABLE "campaigns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "workflow_id" uuid REFERENCES "workflows"("id") ON DELETE SET NULL,
  "name" text NOT NULL,
  "status" "campaign_status" DEFAULT 'draft' NOT NULL,
  "daily_limit" integer DEFAULT 20 NOT NULL,
  "follow_up_enabled" boolean DEFAULT true NOT NULL,
  "follow_up_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "campaigns_user_status_idx" ON "campaigns" ("user_id", "status");

CREATE TABLE "messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "campaign_id" uuid NOT NULL REFERENCES "campaigns"("id") ON DELETE CASCADE,
  "contact_id" uuid NOT NULL REFERENCES "contacts"("id") ON DELETE RESTRICT,
  "kind" "message_kind" NOT NULL,
  "sequence" integer DEFAULT 0 NOT NULL,
  "status" "message_status" DEFAULT 'draft' NOT NULL,
  "recipient" text NOT NULL,
  "subject" text NOT NULL,
  "body" text NOT NULL,
  "idempotency_key" text NOT NULL,
  "provider_message_id" text,
  "scheduled_at" timestamptz,
  "sent_at" timestamptz,
  "failure_code" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "messages_idempotency_unique" ON "messages" ("idempotency_key");
CREATE UNIQUE INDEX "messages_campaign_contact_sequence_unique" ON "messages" ("campaign_id", "contact_id", "sequence");
CREATE INDEX "messages_campaign_status_idx" ON "messages" ("campaign_id", "status");
CREATE INDEX "messages_provider_id_idx" ON "messages" ("provider_message_id");

CREATE TABLE "message_claims" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "message_id" uuid NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
  "claim_text" text NOT NULL,
  "evidence_chunk_id" uuid REFERENCES "evidence_chunks"("id") ON DELETE RESTRICT,
  "portfolio_record_id" uuid REFERENCES "portfolio_records"("id") ON DELETE RESTRICT,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "message_claims_exactly_one_support" CHECK (num_nonnulls("evidence_chunk_id", "portfolio_record_id") = 1)
);
CREATE INDEX "message_claims_message_idx" ON "message_claims" ("message_id");

CREATE TABLE "applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "workflow_id" uuid REFERENCES "workflows"("id") ON DELETE SET NULL,
  "job_id" uuid NOT NULL REFERENCES "jobs"("id") ON DELETE RESTRICT,
  "provider" "ats_provider" NOT NULL,
  "status" "application_status" DEFAULT 'draft' NOT NULL,
  "dry_run" boolean DEFAULT true NOT NULL,
  "form_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "mapped_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "required_field_accuracy" numeric(5,4),
  "submitted_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "applications_user_status_idx" ON "applications" ("user_id", "status");
CREATE INDEX "applications_job_idx" ON "applications" ("job_id");

CREATE TABLE "audit_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "workflow_id" uuid REFERENCES "workflows"("id") ON DELETE SET NULL,
  "request_id" text,
  "event_type" text NOT NULL,
  "outcome" text NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "audit_events_user_created_idx" ON "audit_events" ("user_id", "created_at");
CREATE INDEX "audit_events_workflow_created_idx" ON "audit_events" ("workflow_id", "created_at");
CREATE INDEX "audit_events_request_idx" ON "audit_events" ("request_id");
