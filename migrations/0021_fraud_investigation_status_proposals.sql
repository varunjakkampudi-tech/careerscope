CREATE TABLE "fraud_investigation_evidence" (
	"id" uuid PRIMARY KEY NOT NULL,
	"investigation_id" uuid NOT NULL,
	"author_id" uuid,
	"note" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fraud_investigation_evidence_note_bounded" CHECK (length(btrim("fraud_investigation_evidence"."note")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE TABLE "fraud_investigations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"moderation_case_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"summary" text NOT NULL,
	"opened_by" uuid,
	"outcome" text,
	"decision_note" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fraud_investigations_status_valid" CHECK ("fraud_investigations"."status" IN ('open', 'in_progress', 'decided', 'closed')),
	CONSTRAINT "fraud_investigations_summary_bounded" CHECK (length(btrim("fraud_investigations"."summary")) BETWEEN 1 AND 1000),
	CONSTRAINT "fraud_investigations_outcome_valid" CHECK ("fraud_investigations"."outcome" IS NULL OR "fraud_investigations"."outcome" IN ('confirmed_fraud', 'not_fraud', 'inconclusive', 'referred')),
	CONSTRAINT "fraud_investigations_decision_valid" CHECK (("fraud_investigations"."status" IN ('decided', 'closed') AND "fraud_investigations"."outcome" IS NOT NULL AND "fraud_investigations"."decided_at" IS NOT NULL)
        OR ("fraud_investigations"."status" IN ('open', 'in_progress') AND "fraud_investigations"."outcome" IS NULL AND "fraud_investigations"."decided_at" IS NULL AND "fraud_investigations"."closed_at" IS NULL)),
	CONSTRAINT "fraud_investigations_decision_note_bounded" CHECK ("fraud_investigations"."decision_note" IS NULL OR length("fraud_investigations"."decision_note") <= 2000),
	CONSTRAINT "fraud_investigations_closed_valid" CHECK (("fraud_investigations"."status" = 'closed') = ("fraud_investigations"."closed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "lead_status_proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"proposed_status" text NOT NULL,
	"confidence" text NOT NULL,
	"signals" text[] NOT NULL,
	"snippet_hash" text NOT NULL,
	"snippet_length" integer NOT NULL,
	"base_status" text NOT NULL,
	"base_revision" integer NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "lead_status_proposals_status_valid" CHECK ("lead_status_proposals"."proposed_status" IN ('applied', 'interviewing', 'offer', 'rejected')),
	CONSTRAINT "lead_status_proposals_confidence_valid" CHECK ("lead_status_proposals"."confidence" IN ('high', 'medium', 'low')),
	CONSTRAINT "lead_status_proposals_signals_bounded" CHECK (cardinality("lead_status_proposals"."signals") BETWEEN 1 AND 12),
	CONSTRAINT "lead_status_proposals_hash_valid" CHECK ("lead_status_proposals"."snippet_hash" ~ '^[0-9a-f]{64}$' AND "lead_status_proposals"."snippet_length" BETWEEN 10 AND 8000),
	CONSTRAINT "lead_status_proposals_base_valid" CHECK ("lead_status_proposals"."base_status" IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'archived')
        AND "lead_status_proposals"."base_revision" > 0),
	CONSTRAINT "lead_status_proposals_state_valid" CHECK ("lead_status_proposals"."state" IN ('pending', 'approved', 'rejected', 'superseded')
        AND ("lead_status_proposals"."state" = 'pending') = ("lead_status_proposals"."decided_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "lead_history" ADD COLUMN "status_source" text;--> statement-breakpoint
ALTER TABLE "fraud_investigation_evidence" ADD CONSTRAINT "fraud_investigation_evidence_investigation_id_fraud_investigations_id_fk" FOREIGN KEY ("investigation_id") REFERENCES "public"."fraud_investigations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fraud_investigation_evidence" ADD CONSTRAINT "fraud_investigation_evidence_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fraud_investigations" ADD CONSTRAINT "fraud_investigations_moderation_case_id_moderation_cases_id_fk" FOREIGN KEY ("moderation_case_id") REFERENCES "public"."moderation_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fraud_investigations" ADD CONSTRAINT "fraud_investigations_opened_by_users_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fraud_investigations" ADD CONSTRAINT "fraud_investigations_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_status_proposals" ADD CONSTRAINT "lead_status_proposals_owner_lead_fk" FOREIGN KEY ("owner_id","lead_id") REFERENCES "public"."saved_leads"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fraud_investigation_evidence_investigation_idx" ON "fraud_investigation_evidence" USING btree ("investigation_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "fraud_investigations_one_active_per_case" ON "fraud_investigations" USING btree ("moderation_case_id") WHERE "fraud_investigations"."status" IN ('open', 'in_progress');--> statement-breakpoint
CREATE INDEX "fraud_investigations_status_created_idx" ON "fraud_investigations" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "fraud_investigations_case_idx" ON "fraud_investigations" USING btree ("moderation_case_id","created_at");--> statement-breakpoint
CREATE INDEX "lead_status_proposals_owner_lead_idx" ON "lead_status_proposals" USING btree ("owner_id","lead_id","created_at");--> statement-breakpoint
ALTER TABLE "lead_history" ADD CONSTRAINT "lead_history_status_source_valid" CHECK ("lead_history"."status_source" IS NULL OR "lead_history"."status_source" = 'candidate-approved-from-pasted-text');