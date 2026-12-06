CREATE TABLE "assistant_saved_conversations" (
	"user_id" text PRIMARY KEY NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"exchanges" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_saved_conversations_bounded_exchanges" CHECK (
      CASE WHEN jsonb_typeof("assistant_saved_conversations"."exchanges") = 'array'
        THEN jsonb_array_length("assistant_saved_conversations"."exchanges") BETWEEN 1 AND 12
          AND octet_length("assistant_saved_conversations"."exchanges"::text) <= 65536
        ELSE false
      END
    )
);
--> statement-breakpoint
ALTER TABLE "assistant_saved_conversations" ADD CONSTRAINT "assistant_saved_conversations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "assistant_saved_conversations" ENABLE ROW LEVEL SECURITY;
