ALTER TYPE "public"."application_status" ADD VALUE 'submitting' BEFORE 'submitted';--> statement-breakpoint
ALTER TYPE "public"."application_status" ADD VALUE 'outcome_unknown' BEFORE 'failed';--> statement-breakpoint
ALTER TYPE "public"."message_status" ADD VALUE 'sending' BEFORE 'sent';--> statement-breakpoint
ALTER TYPE "public"."message_status" ADD VALUE 'outcome_unknown' BEFORE 'failed';--> statement-breakpoint
CREATE TABLE "job_embeddings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_version_id" uuid NOT NULL,
	"model" text NOT NULL,
	"embedding" real[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppressions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"email" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "message_claims" DROP CONSTRAINT "message_claims_portfolio_record_id_portfolio_records_id_fk";
--> statement-breakpoint
ALTER TABLE "messages" DROP CONSTRAINT "messages_contact_id_contacts_id_fk";
--> statement-breakpoint
DROP INDEX "contacts_company_email_unique";--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "approval_id" uuid;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "form_hash" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "handoff_reason" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "confirmation_text" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "approval_id" uuid;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "sender_email" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "user_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "provider_thread_id" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "stop_reason" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "replied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "bounced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "job_embeddings" ADD CONSTRAINT "job_embeddings_job_version_id_job_versions_id_fk" FOREIGN KEY ("job_version_id") REFERENCES "public"."job_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppressions" ADD CONSTRAINT "suppressions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "job_embeddings_version_model_unique" ON "job_embeddings" USING btree ("job_version_id","model");--> statement-breakpoint
CREATE UNIQUE INDEX "suppressions_user_email_unique" ON "suppressions" USING btree ("user_id","email");--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_claims" ADD CONSTRAINT "message_claims_portfolio_record_id_portfolio_records_id_fk" FOREIGN KEY ("portfolio_record_id") REFERENCES "public"."portfolio_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "applications_user_job_submission_unique" ON "applications" USING btree ("user_id","job_id") WHERE "applications"."claimed_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_user_company_email_unique" ON "contacts" USING btree ("user_id","company_id","email");--> statement-breakpoint
CREATE INDEX "contacts_expires_idx" ON "contacts" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "messages_due_idx" ON "messages" USING btree ("status","scheduled_at");