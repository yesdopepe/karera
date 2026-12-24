CREATE TYPE "public"."research_status" AS ENUM('queued', 'reading', 'checking', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "application_screenshots" (
	"application_id" uuid PRIMARY KEY NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_screenshots_size" CHECK (octet_length("application_screenshots"."bytes") BETWEEN 1 AND 5242880)
);
--> statement-breakpoint
ALTER TABLE "application_screenshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "company_research" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"company_id" uuid,
	"job_id" uuid,
	"website" text NOT NULL,
	"role_title" text,
	"status" "research_status" DEFAULT 'queued' NOT NULL,
	"problem" text,
	"pages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"claims" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"channels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_research" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "gmail_connections" (
	"user_id" text PRIMARY KEY NOT NULL,
	"account_row_id" text NOT NULL,
	"email" text NOT NULL,
	"history_id" text,
	"reconnect_required" boolean DEFAULT false NOT NULL,
	"synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gmail_connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "job_boards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "ats_provider" NOT NULL,
	"region" text DEFAULT 'global' NOT NULL,
	"slug" text NOT NULL,
	"company" text NOT NULL,
	"company_id" uuid,
	"added_by_user_id" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_checked_at" timestamp with time zone,
	"last_succeeded_at" timestamp with time zone,
	"last_status" text,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"open_jobs" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_boards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "outreach_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"research_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"language" text NOT NULL,
	"tone" text NOT NULL,
	"length" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"sentences" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"removed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"campaign_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outreach_drafts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "saved_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"question_key" text NOT NULL,
	"question" text NOT NULL,
	"answer" jsonb NOT NULL,
	"company" text,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "saved_answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conversation_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"turn_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"call_id" text NOT NULL,
	"tool" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"label" text NOT NULL,
	"shown" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"output" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "conversation_steps_status" CHECK ("conversation_steps"."status" in ('running', 'done', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "conversation_steps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conversation_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"message" text NOT NULL,
	"reply" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"problem" text,
	"run_id" uuid,
	"lease_until" timestamp with time zone,
	"stop_requested_at" timestamp with time zone,
	"model" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "conversation_turns_status" CHECK ("conversation_turns"."status" in ('running', 'waiting', 'done', 'failed', 'stopped'))
);
--> statement-breakpoint
ALTER TABLE "conversation_turns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conversation_waits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"turn_id" uuid NOT NULL,
	"call_id" text NOT NULL,
	"kind" text NOT NULL,
	"record_id" uuid NOT NULL,
	"asked_hash" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"approval_id" uuid,
	"approved_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "conversation_waits_kind" CHECK ("conversation_waits"."kind" in ('application', 'campaign')),
	CONSTRAINT "conversation_waits_status" CHECK ("conversation_waits"."status" in ('waiting', 'approved', 'declined', 'expired', 'gone')),
	CONSTRAINT "conversation_waits_approved" CHECK ("conversation_waits"."status" <> 'approved' or ("conversation_waits"."approval_id" is not null and "conversation_waits"."approved_hash" is not null))
);
--> statement-breakpoint
ALTER TABLE "conversation_waits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "job_features" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_version_id" uuid NOT NULL,
	"extraction_version" text NOT NULL,
	"model" text NOT NULL,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"work_mode" text,
	"task_family" text,
	"seniority" text,
	"location_market" text,
	"company_type" text,
	"language" text,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_features" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "job_marks" (
	"user_id" text NOT NULL,
	"job_id" uuid NOT NULL,
	"mark" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_marks_user_id_job_id_pk" PRIMARY KEY("user_id","job_id")
);
--> statement-breakpoint
ALTER TABLE "job_marks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "profile_embeddings" (
	"candidate_profile_id" uuid PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"text_hash" text NOT NULL,
	"embedding" real[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profile_embeddings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "profile_matches" (
	"candidate_profile_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"score" real NOT NULL,
	CONSTRAINT "profile_matches_candidate_profile_id_job_id_pk" PRIMARY KEY("candidate_profile_id","job_id")
);
--> statement-breakpoint
ALTER TABLE "profile_matches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rateLimit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "applications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "approvals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "campaigns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "candidate_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "companies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contact_verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contacts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "evidence_chunks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "job_embeddings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "job_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "message_claims" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "portfolio_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "preference_responses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "preference_states" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "source_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "suppressions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "message_claims" DROP CONSTRAINT "message_claims_portfolio_record_id_portfolio_records_id_fk";
--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "status" SET DEFAULT 'draft'::text;--> statement-breakpoint
-- The old practice runs never reached an employer, so they must not look submitted.
UPDATE "applications" SET "status" = 'cancelled' WHERE "status" = 'dry_run_complete' OR ("dry_run" AND "status" = 'submitted');--> statement-breakpoint
UPDATE "applications" SET "status" = 'ready_for_preview' WHERE "status" = 'waiting_approval';--> statement-breakpoint
DROP TYPE "public"."application_status";--> statement-breakpoint
CREATE TYPE "public"."application_status" AS ENUM('draft', 'preparing', 'ready_for_preview', 'queued', 'submitting', 'submitted', 'outcome_unknown', 'failed', 'cancelled', 'needs_user');--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "status" SET DEFAULT 'draft'::"public"."application_status";--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "status" SET DATA TYPE "public"."application_status" USING "status"::"public"."application_status";--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "stop_reason" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "board_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "current_version_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "location" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "search_text" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "posted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "application_screenshots" ADD CONSTRAINT "application_screenshots_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_research" ADD CONSTRAINT "company_research_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_research" ADD CONSTRAINT "company_research_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_research" ADD CONSTRAINT "company_research_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gmail_connections" ADD CONSTRAINT "gmail_connections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gmail_connections" ADD CONSTRAINT "gmail_connections_account_row_id_account_id_fk" FOREIGN KEY ("account_row_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_boards" ADD CONSTRAINT "job_boards_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_boards" ADD CONSTRAINT "job_boards_added_by_user_id_user_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_drafts" ADD CONSTRAINT "outreach_drafts_research_id_company_research_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."company_research"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_drafts" ADD CONSTRAINT "outreach_drafts_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_drafts" ADD CONSTRAINT "outreach_drafts_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_answers" ADD CONSTRAINT "saved_answers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_steps" ADD CONSTRAINT "conversation_steps_turn_id_conversation_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."conversation_turns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_turns" ADD CONSTRAINT "conversation_turns_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_waits" ADD CONSTRAINT "conversation_waits_turn_id_conversation_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."conversation_turns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_features" ADD CONSTRAINT "job_features_job_version_id_job_versions_id_fk" FOREIGN KEY ("job_version_id") REFERENCES "public"."job_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_marks" ADD CONSTRAINT "job_marks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_marks" ADD CONSTRAINT "job_marks_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_embeddings" ADD CONSTRAINT "profile_embeddings_candidate_profile_id_candidate_profiles_id_fk" FOREIGN KEY ("candidate_profile_id") REFERENCES "public"."candidate_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_matches" ADD CONSTRAINT "profile_matches_candidate_profile_id_candidate_profiles_id_fk" FOREIGN KEY ("candidate_profile_id") REFERENCES "public"."candidate_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_matches" ADD CONSTRAINT "profile_matches_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_research_user_created_idx" ON "company_research" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "job_boards_provider_region_slug_unique" ON "job_boards" USING btree ("provider","region","slug");--> statement-breakpoint
CREATE INDEX "job_boards_added_by_idx" ON "job_boards" USING btree ("added_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_drafts_research_contact_unique" ON "outreach_drafts" USING btree ("research_id","contact_id");--> statement-breakpoint
CREATE INDEX "outreach_drafts_contact_idx" ON "outreach_drafts" USING btree ("contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_answers_user_question_unique" ON "saved_answers" USING btree ("user_id","question_key");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_steps_call_unique" ON "conversation_steps" USING btree ("turn_id","call_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_steps_position_unique" ON "conversation_steps" USING btree ("turn_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_turns_position_unique" ON "conversation_turns" USING btree ("conversation_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_turns_one_running" ON "conversation_turns" USING btree ("conversation_id") WHERE "conversation_turns"."status" = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_waits_call_unique" ON "conversation_waits" USING btree ("turn_id","call_id");--> statement-breakpoint
CREATE INDEX "conversation_waits_record_idx" ON "conversation_waits" USING btree ("kind","record_id");--> statement-breakpoint
CREATE INDEX "conversations_user_updated_idx" ON "conversations" USING btree ("user_id","updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "job_features_version_extraction_unique" ON "job_features" USING btree ("job_version_id","extraction_version");--> statement-breakpoint
CREATE INDEX "job_marks_job_idx" ON "job_marks" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "profile_matches_job_idx" ON "profile_matches" USING btree ("job_id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_board_id_job_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."job_boards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_current_version_id_job_versions_id_fk" FOREIGN KEY ("current_version_id") REFERENCES "public"."job_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_claims" ADD CONSTRAINT "message_claims_portfolio_record_id_portfolio_records_id_fk" FOREIGN KEY ("portfolio_record_id") REFERENCES "public"."portfolio_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jobs_board_idx" ON "jobs" USING btree ("board_id");--> statement-breakpoint
CREATE INDEX "jobs_current_version_idx" ON "jobs" USING btree ("current_version_id");--> statement-breakpoint
CREATE INDEX "messages_provider_thread_idx" ON "messages" USING btree ("provider_thread_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_contact_initial_claim_unique" ON "messages" USING btree ("contact_id") WHERE "messages"."kind" = 'initial' and "messages"."claimed_at" is not null;--> statement-breakpoint
ALTER TABLE "applications" DROP COLUMN "dry_run";