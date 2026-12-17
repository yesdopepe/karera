CREATE TABLE "candidate_resumes" (
	"user_id" text PRIMARY KEY NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_resumes_allowed_media" CHECK ("candidate_resumes"."mime_type" IN ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
	CONSTRAINT "candidate_resumes_file_size" CHECK (octet_length("candidate_resumes"."bytes") BETWEEN 1 AND 3145728),
	CONSTRAINT "candidate_resumes_name_size" CHECK (char_length("candidate_resumes"."filename") BETWEEN 1 AND 120)
);
--> statement-breakpoint
ALTER TABLE "candidate_resumes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "candidate_resumes" ADD CONSTRAINT "candidate_resumes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;