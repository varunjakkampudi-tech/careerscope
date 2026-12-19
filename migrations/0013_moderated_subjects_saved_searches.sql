-- Stage 16 hide/restore + Stage 12 saved searches.
-- moderated_subjects: one row per subject hidden by an actioned moderation case;
-- deleting the row (dismissal after appeal) restores visibility. For jobs the
-- subject_id is the posting fingerprint filtered by market/search reads.
CREATE TABLE "moderated_subjects" (
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"case_id" uuid NOT NULL,
	"hidden_by" uuid,
	"hidden_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderated_subjects_subject_type_subject_id_pk" PRIMARY KEY("subject_type","subject_id"),
	CONSTRAINT "moderated_subjects_type_valid" CHECK ("moderated_subjects"."subject_type" IN ('job', 'profile', 'message', 'account', 'other')),
	CONSTRAINT "moderated_subjects_id_bounded" CHECK (length(btrim("moderated_subjects"."subject_id")) BETWEEN 1 AND 256)
);
--> statement-breakpoint
CREATE TABLE "saved_searches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"query" text NOT NULL,
	"schedule" text DEFAULT 'daily' NOT NULL,
	"alert_enabled" boolean DEFAULT true NOT NULL,
	"last_alerted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_searches_name_bounded" CHECK (length(btrim("saved_searches"."name")) BETWEEN 1 AND 80),
	CONSTRAINT "saved_searches_query_bounded" CHECK (length(btrim("saved_searches"."query")) BETWEEN 1 AND 200),
	CONSTRAINT "saved_searches_schedule_valid" CHECK ("saved_searches"."schedule" IN ('daily', 'weekly', 'off'))
);
--> statement-breakpoint
ALTER TABLE "moderated_subjects" ADD CONSTRAINT "moderated_subjects_case_id_moderation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."moderation_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderated_subjects" ADD CONSTRAINT "moderated_subjects_hidden_by_users_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_searches" ADD CONSTRAINT "saved_searches_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "saved_searches_owner_name_unique" ON "saved_searches" USING btree ("owner_id",lower("name"));--> statement-breakpoint
CREATE INDEX "saved_searches_owner_created_idx" ON "saved_searches" USING btree ("owner_id","created_at");
