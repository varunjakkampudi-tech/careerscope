-- Stage 16: RBAC roles (moderator/super_admin join candidate/admin; the existing
-- users_admin_requires_totp check already requires a confirmed authenticator for every
-- non-candidate role), moderation cases, privacy (DSAR) requests and the append-only
-- audit log. The trigger at the end is hand-written: Drizzle has no trigger model, so it
-- is not in schema.ts or the snapshot, and the migration tests count only tables,
-- columns, indexes and constraints.
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_id" uuid NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sequence" bigserial NOT NULL,
	CONSTRAINT "audit_logs_sequence_unique" UNIQUE("sequence"),
	CONSTRAINT "audit_logs_actor_role_valid" CHECK ("audit_logs"."actor_role" IN ('candidate', 'moderator', 'admin', 'super_admin')),
	CONSTRAINT "audit_logs_action_valid" CHECK ("audit_logs"."action" ~ '^[a-z][a-z0-9_.-]{0,127}$'),
	CONSTRAINT "audit_logs_target_type_valid" CHECK ("audit_logs"."target_type" ~ '^[a-z][a-z0-9_-]{0,63}$'),
	CONSTRAINT "audit_logs_target_id_bounded" CHECK ("audit_logs"."target_id" IS NULL OR length("audit_logs"."target_id") BETWEEN 1 AND 256),
	CONSTRAINT "audit_logs_metadata_bounded" CHECK (jsonb_typeof("audit_logs"."metadata") = 'object' AND octet_length("audit_logs"."metadata"::text) <= 4096),
	CONSTRAINT "audit_logs_request_id_bounded" CHECK ("audit_logs"."request_id" IS NULL OR length("audit_logs"."request_id") BETWEEN 1 AND 128)
);
--> statement-breakpoint
CREATE TABLE "moderation_cases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"reporter_id" uuid,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"reason" text NOT NULL,
	"details" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"assigned_to" uuid,
	"decided_by" uuid,
	"decision_note" text,
	"decided_at" timestamp with time zone,
	"appeal_reason" text,
	"appeal_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_cases_subject_type_valid" CHECK ("moderation_cases"."subject_type" IN ('job', 'profile', 'message', 'account', 'other')),
	CONSTRAINT "moderation_cases_subject_id_bounded" CHECK (length(btrim("moderation_cases"."subject_id")) BETWEEN 1 AND 256),
	CONSTRAINT "moderation_cases_reason_valid" CHECK ("moderation_cases"."reason" IN ('spam', 'scam', 'harassment', 'incorrect', 'duplicate', 'suspicious', 'other')),
	CONSTRAINT "moderation_cases_details_bounded" CHECK (length("moderation_cases"."details") <= 2000),
	CONSTRAINT "moderation_cases_status_valid" CHECK ("moderation_cases"."status" IN ('open', 'in_review', 'actioned', 'dismissed', 'appealed')),
	CONSTRAINT "moderation_cases_decision_note_bounded" CHECK ("moderation_cases"."decision_note" IS NULL OR length("moderation_cases"."decision_note") <= 2000),
	CONSTRAINT "moderation_cases_appeal_valid" CHECK ("moderation_cases"."appeal_count" BETWEEN 0 AND 1
        AND ("moderation_cases"."appeal_count" = 0 OR ("moderation_cases"."appeal_reason" IS NOT NULL AND length(btrim("moderation_cases"."appeal_reason")) BETWEEN 1 AND 2000)))
);
--> statement-breakpoint
CREATE TABLE "privacy_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid,
	"type" text NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"details" text DEFAULT '' NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"handled_by" uuid,
	"resolution_note" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_requests_type_valid" CHECK ("privacy_requests"."type" IN ('access', 'erasure', 'rectification')),
	CONSTRAINT "privacy_requests_status_valid" CHECK ("privacy_requests"."status" IN ('received', 'in_progress', 'completed', 'rejected', 'withdrawn')),
	CONSTRAINT "privacy_requests_details_bounded" CHECK (length("privacy_requests"."details") <= 2000),
	CONSTRAINT "privacy_requests_due_after_creation" CHECK ("privacy_requests"."due_at" > "privacy_requests"."created_at"),
	CONSTRAINT "privacy_requests_resolution_valid" CHECK (("privacy_requests"."status" IN ('completed', 'rejected', 'withdrawn') AND "privacy_requests"."resolved_at" IS NOT NULL)
        OR ("privacy_requests"."status" IN ('received', 'in_progress') AND "privacy_requests"."resolved_at" IS NULL)),
	CONSTRAINT "privacy_requests_resolution_note_bounded" CHECK ("privacy_requests"."resolution_note" IS NULL OR length("privacy_requests"."resolution_note") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_role_valid";--> statement-breakpoint
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_actor_created_idx" ON "audit_logs" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_action_created_idx" ON "audit_logs" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_target_created_idx" ON "audit_logs" USING btree ("target_type","target_id","created_at");--> statement-breakpoint
CREATE INDEX "moderation_cases_status_created_idx" ON "moderation_cases" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "moderation_cases_reporter_created_idx" ON "moderation_cases" USING btree ("reporter_id","created_at");--> statement-breakpoint
CREATE INDEX "moderation_cases_subject_idx" ON "moderation_cases" USING btree ("subject_type","subject_id");--> statement-breakpoint
CREATE INDEX "privacy_requests_owner_created_idx" ON "privacy_requests" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_status_due_idx" ON "privacy_requests" USING btree ("status","due_at");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_valid" CHECK ("users"."role" IN ('candidate', 'moderator', 'admin', 'super_admin'));--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.careerscope_audit_logs_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION public.careerscope_audit_logs_append_only();--> statement-breakpoint
CREATE TRIGGER "audit_logs_no_truncate" BEFORE TRUNCATE ON "audit_logs"
FOR EACH STATEMENT EXECUTE FUNCTION public.careerscope_audit_logs_append_only();
