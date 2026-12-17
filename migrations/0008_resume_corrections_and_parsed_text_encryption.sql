CREATE TABLE "resume_field_corrections" (
	"owner_id" uuid NOT NULL,
	"upload_id" uuid NOT NULL,
	"field" text NOT NULL,
	"decision" text NOT NULL,
	"value" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resume_field_corrections_owner_id_upload_id_field_pk" PRIMARY KEY("owner_id","upload_id","field"),
	CONSTRAINT "resume_field_correction_field_valid" CHECK ("resume_field_corrections"."field" IN ('fullName', 'email', 'phone', 'location', 'linkedin', 'github', 'portfolio', 'techStack', 'titles', 'yearsOfExperience', 'education', 'experience')),
	CONSTRAINT "resume_field_correction_state_valid" CHECK (
      ("resume_field_corrections"."decision" = 'edited' AND "resume_field_corrections"."value" IS NOT NULL AND length("resume_field_corrections"."value") BETWEEN 1 AND 4200)
      OR ("resume_field_corrections"."decision" IN ('accepted', 'rejected') AND "resume_field_corrections"."value" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "resume_results" DROP CONSTRAINT "resume_result_state_valid";--> statement-breakpoint
ALTER TABLE "resume_results" ADD COLUMN "parsed_text_encrypted" text;--> statement-breakpoint
ALTER TABLE "resume_field_corrections" ADD CONSTRAINT "resume_field_corrections_owner_id_upload_id_resume_uploads_owner_id_id_fk" FOREIGN KEY ("owner_id","upload_id") REFERENCES "public"."resume_uploads"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resume_results" ADD CONSTRAINT "resume_result_state_valid" CHECK (
      ("resume_results"."status" = 'parsed' AND "resume_results"."parsed" IS NOT NULL AND "resume_results"."error_code" IS NULL
        AND jsonb_typeof("resume_results"."parsed") = 'object' AND octet_length("resume_results"."parsed"::text) <= 1048576
        AND ("resume_results"."parsed_text_encrypted" IS NULL
          OR (length("resume_results"."parsed_text_encrypted") BETWEEN 1 AND 1048576
            AND "resume_results"."parsed_text_encrypted" LIKE 'CSP1.%')))
      OR ("resume_results"."status" = 'rejected' AND "resume_results"."parsed" IS NULL
        AND "resume_results"."parsed_text_encrypted" IS NULL
        AND "resume_results"."error_code" IS NOT NULL AND "resume_results"."error_code" IN ('invalid_document', 'processing_failed')));