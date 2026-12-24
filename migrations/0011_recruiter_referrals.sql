CREATE TABLE "candidate_consents" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"discoverable" boolean DEFAULT false NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_consents_withdrawal_wins" CHECK ("candidate_consents"."withdrawn_at" IS NULL OR "candidate_consents"."discoverable" = false)
);
--> statement-breakpoint
CREATE TABLE "employer_members" (
	"employer_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"team_role" text DEFAULT 'viewer' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employer_members_pkey" PRIMARY KEY("employer_id","user_id"),
	CONSTRAINT "employer_members_role_valid" CHECK ("employer_members"."team_role" IN ('viewer', 'recruiter', 'admin', 'owner'))
);
--> statement-breakpoint
CREATE TABLE "employer_postings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"employer_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"submitted_by" uuid,
	"approved_by" uuid,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employer_postings_title_bounded" CHECK (length(btrim("employer_postings"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "employer_postings_description_bounded" CHECK (length("employer_postings"."description") <= 20000),
	CONSTRAINT "employer_postings_status_valid" CHECK ("employer_postings"."status" IN ('draft', 'pending_approval', 'published', 'paused', 'expired', 'rejected')),
	CONSTRAINT "employer_postings_four_eyes" CHECK ("employer_postings"."approved_by" IS NULL OR "employer_postings"."submitted_by" IS NULL OR "employer_postings"."approved_by" <> "employer_postings"."submitted_by")
);
--> statement-breakpoint
CREATE TABLE "employers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"domain" text NOT NULL,
	"verification_status" text DEFAULT 'unverified' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employers_name_bounded" CHECK (length(btrim("employers"."name")) BETWEEN 1 AND 200),
	CONSTRAINT "employers_domain_bounded" CHECK (length(btrim("employers"."domain")) BETWEEN 3 AND 253),
	CONSTRAINT "employers_verification_valid" CHECK ("employers"."verification_status" IN ('unverified', 'pending', 'verified', 'rejected', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "recruiter_invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"employer_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"status" text DEFAULT 'sent' NOT NULL,
	"pipeline_stage" text DEFAULT 'invited' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiter_invitations_status_valid" CHECK ("recruiter_invitations"."status" IN ('sent', 'accepted', 'declined', 'withdrawn', 'expired')),
	CONSTRAINT "recruiter_invitations_stage_valid" CHECK ("recruiter_invitations"."pipeline_stage" IN ('sourced', 'invited', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "referral_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"candidate_id" uuid NOT NULL,
	"referrer_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"candidate_consented" boolean DEFAULT false NOT NULL,
	"referrer_consented" boolean DEFAULT false NOT NULL,
	"outcome" text DEFAULT 'unknown' NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_requests_status_valid" CHECK ("referral_requests"."status" IN ('pending', 'accepted', 'declined', 'introduced', 'completed', 'withdrawn', 'revoked', 'expired')),
	CONSTRAINT "referral_requests_message_bounded" CHECK (length("referral_requests"."message") <= 2000),
	CONSTRAINT "referral_requests_not_self" CHECK ("referral_requests"."candidate_id" <> "referral_requests"."referrer_id"),
	CONSTRAINT "referral_requests_outcome_valid" CHECK ("referral_requests"."outcome" IN ('unknown', 'applied', 'interviewing', 'offer', 'hired', 'not_progressed')),
	CONSTRAINT "referral_requests_revocation_erases" CHECK ("referral_requests"."status" <> 'revoked' OR ("referral_requests"."message" = '' AND "referral_requests"."candidate_consented" = false AND "referral_requests"."referrer_consented" = false AND "referral_requests"."revoked_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "referrer_profiles" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"company_name" text NOT NULL,
	"company_domain" text NOT NULL,
	"verification_status" text DEFAULT 'unverified' NOT NULL,
	"association_verified" boolean DEFAULT false NOT NULL,
	"available" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referrer_profiles_company_bounded" CHECK (length(btrim("referrer_profiles"."company_name")) BETWEEN 1 AND 200 AND length(btrim("referrer_profiles"."company_domain")) BETWEEN 3 AND 253),
	CONSTRAINT "referrer_profiles_verification_valid" CHECK ("referrer_profiles"."verification_status" IN ('unverified', 'pending', 'verified', 'rejected', 'suspended')),
	CONSTRAINT "referrer_profiles_availability_gated" CHECK ("referrer_profiles"."available" = false OR ("referrer_profiles"."verification_status" = 'verified' AND "referrer_profiles"."association_verified" = true))
);
--> statement-breakpoint
ALTER TABLE "candidate_consents" ADD CONSTRAINT "candidate_consents_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employer_members" ADD CONSTRAINT "employer_members_employer_id_employers_id_fk" FOREIGN KEY ("employer_id") REFERENCES "public"."employers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employer_members" ADD CONSTRAINT "employer_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employer_postings" ADD CONSTRAINT "employer_postings_employer_id_employers_id_fk" FOREIGN KEY ("employer_id") REFERENCES "public"."employers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employer_postings" ADD CONSTRAINT "employer_postings_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employer_postings" ADD CONSTRAINT "employer_postings_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiter_invitations" ADD CONSTRAINT "recruiter_invitations_employer_id_employers_id_fk" FOREIGN KEY ("employer_id") REFERENCES "public"."employers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiter_invitations" ADD CONSTRAINT "recruiter_invitations_candidate_id_users_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_requests" ADD CONSTRAINT "referral_requests_candidate_id_users_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_requests" ADD CONSTRAINT "referral_requests_referrer_id_users_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrer_profiles" ADD CONSTRAINT "referrer_profiles_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "employer_members_user_idx" ON "employer_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "employer_postings_employer_status_idx" ON "employer_postings" USING btree ("employer_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "employers_domain_unique" ON "employers" USING btree ("domain");--> statement-breakpoint
CREATE UNIQUE INDEX "recruiter_invitations_pair_unique" ON "recruiter_invitations" USING btree ("employer_id","candidate_id");--> statement-breakpoint
CREATE INDEX "recruiter_invitations_candidate_idx" ON "recruiter_invitations" USING btree ("candidate_id","status");--> statement-breakpoint
CREATE INDEX "referral_requests_candidate_idx" ON "referral_requests" USING btree ("candidate_id","created_at");--> statement-breakpoint
CREATE INDEX "referral_requests_referrer_idx" ON "referral_requests" USING btree ("referrer_id","status");