CREATE TABLE "recruiter_interview_schedules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"invitation_id" uuid NOT NULL,
	"employer_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"proposed_by" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"time_zone" text NOT NULL,
	"format" text NOT NULL,
	"details" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiter_schedules_window_valid" CHECK ("recruiter_interview_schedules"."ends_at" > "recruiter_interview_schedules"."starts_at" AND "recruiter_interview_schedules"."ends_at" - "recruiter_interview_schedules"."starts_at" <= interval '8 hours'),
	CONSTRAINT "recruiter_schedules_status_valid" CHECK ("recruiter_interview_schedules"."status" IN ('proposed', 'confirmed', 'declined', 'cancelled')),
	CONSTRAINT "recruiter_schedules_format_valid" CHECK ("recruiter_interview_schedules"."format" IN ('video', 'phone', 'in_person')),
	CONSTRAINT "recruiter_schedules_text_bounded" CHECK (length(btrim("recruiter_interview_schedules"."time_zone")) BETWEEN 1 AND 128 AND length("recruiter_interview_schedules"."details") <= 500)
);
--> statement-breakpoint
CREATE TABLE "referral_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_id" uuid NOT NULL,
	"sender_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_messages_body_bounded" CHECK (length(btrim("referral_messages"."body")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "recruiter_interview_schedules" ADD CONSTRAINT "recruiter_interview_schedules_invitation_id_recruiter_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."recruiter_invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiter_interview_schedules" ADD CONSTRAINT "recruiter_interview_schedules_employer_id_employers_id_fk" FOREIGN KEY ("employer_id") REFERENCES "public"."employers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiter_interview_schedules" ADD CONSTRAINT "recruiter_interview_schedules_candidate_id_users_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiter_interview_schedules" ADD CONSTRAINT "recruiter_interview_schedules_proposed_by_users_id_fk" FOREIGN KEY ("proposed_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_messages" ADD CONSTRAINT "referral_messages_request_id_referral_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."referral_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_messages" ADD CONSTRAINT "referral_messages_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recruiter_schedules_invitation_idx" ON "recruiter_interview_schedules" USING btree ("invitation_id","starts_at");--> statement-breakpoint
CREATE INDEX "recruiter_schedules_candidate_idx" ON "recruiter_interview_schedules" USING btree ("candidate_id","starts_at");--> statement-breakpoint
CREATE INDEX "referral_messages_request_idx" ON "referral_messages" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE INDEX "referral_messages_sender_idx" ON "referral_messages" USING btree ("sender_id","created_at");