CREATE TABLE "skill_study_plans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"skill" text NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"target_date" date,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_study_plans_skill_bounded" CHECK (length(btrim("skill_study_plans"."skill")) BETWEEN 1 AND 80),
	CONSTRAINT "skill_study_plans_status_valid" CHECK ("skill_study_plans"."status" IN ('planned', 'learning', 'done')),
	CONSTRAINT "skill_study_plans_note_bounded" CHECK ("skill_study_plans"."note" IS NULL OR length("skill_study_plans"."note") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "skill_study_plans" ADD CONSTRAINT "skill_study_plans_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "skill_study_plans_owner_skill_unique" ON "skill_study_plans" USING btree ("owner_id",lower("skill"));--> statement-breakpoint
CREATE INDEX "skill_study_plans_owner_created_idx" ON "skill_study_plans" USING btree ("owner_id","created_at");