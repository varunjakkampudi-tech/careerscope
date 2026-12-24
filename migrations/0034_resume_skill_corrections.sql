CREATE TABLE "resume_skill_corrections" (
	"owner_id" uuid NOT NULL,
	"upload_id" uuid NOT NULL,
	"skill" text NOT NULL,
	"decision" text NOT NULL,
	"replacement" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resume_skill_corrections_owner_id_upload_id_skill_pk" PRIMARY KEY("owner_id","upload_id","skill"),
	CONSTRAINT "resume_skill_correction_state_valid" CHECK (
      length("resume_skill_corrections"."skill") BETWEEN 1 AND 120
      AND (("resume_skill_corrections"."decision" = 'renamed' AND "resume_skill_corrections"."replacement" IS NOT NULL
            AND length("resume_skill_corrections"."replacement") BETWEEN 1 AND 120)
        OR ("resume_skill_corrections"."decision" = 'excluded' AND "resume_skill_corrections"."replacement" IS NULL)))
);
--> statement-breakpoint
ALTER TABLE "resume_skill_corrections" ADD CONSTRAINT "resume_skill_corrections_owner_id_upload_id_resume_uploads_owner_id_id_fk" FOREIGN KEY ("owner_id","upload_id") REFERENCES "public"."resume_uploads"("owner_id","id") ON DELETE cascade ON UPDATE no action;