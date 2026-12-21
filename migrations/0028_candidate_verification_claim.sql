CREATE TABLE "candidate_verifications" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"statement" text DEFAULT '' NOT NULL,
	"confirms_own_profile" boolean DEFAULT false NOT NULL,
	"confirms_accurate" boolean DEFAULT false NOT NULL,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_verifications_status_valid" CHECK ("candidate_verifications"."status" IN ('pending', 'verified_claim', 'rejected', 'suspended', 'withdrawn')),
	CONSTRAINT "candidate_verifications_statement_bounded" CHECK (length("candidate_verifications"."statement") <= 500),
	CONSTRAINT "candidate_verifications_attestation_consistent" CHECK (("candidate_verifications"."status" = 'withdrawn' AND "candidate_verifications"."statement" = ''
          AND "candidate_verifications"."confirms_own_profile" = false AND "candidate_verifications"."confirms_accurate" = false
          AND "candidate_verifications"."submitted_at" IS NULL AND "candidate_verifications"."decided_at" IS NULL)
        OR ("candidate_verifications"."status" <> 'withdrawn' AND "candidate_verifications"."confirms_own_profile" = true
          AND "candidate_verifications"."confirms_accurate" = true AND "candidate_verifications"."submitted_at" IS NOT NULL)),
	CONSTRAINT "candidate_verifications_decision_consistent" CHECK (("candidate_verifications"."status" IN ('verified_claim', 'rejected', 'suspended')
          AND "candidate_verifications"."decided_at" IS NOT NULL)
        OR ("candidate_verifications"."status" IN ('pending', 'withdrawn') AND "candidate_verifications"."decided_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "candidate_verifications" ADD CONSTRAINT "candidate_verifications_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_verifications" ADD CONSTRAINT "candidate_verifications_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidate_verifications_status_submitted_idx" ON "candidate_verifications" USING btree ("status","submitted_at");