CREATE TABLE "resume_builder_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"template_id" text DEFAULT 'classic' NOT NULL,
	"document" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resume_builder_documents_title_bounded" CHECK (length(btrim("resume_builder_documents"."title")) BETWEEN 1 AND 160),
	CONSTRAINT "resume_builder_documents_template_valid" CHECK ("resume_builder_documents"."template_id" IN ('classic', 'modern', 'compact')),
	CONSTRAINT "resume_builder_documents_version_positive" CHECK ("resume_builder_documents"."version" BETWEEN 1 AND 1000),
	CONSTRAINT "resume_builder_documents_document_bounded" CHECK (jsonb_typeof("resume_builder_documents"."document") = 'object' AND octet_length("resume_builder_documents"."document"::text) <= 131072)
);
--> statement-breakpoint
ALTER TABLE "resume_builder_documents" ADD CONSTRAINT "resume_builder_documents_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "resume_builder_documents_owner_group_version" ON "resume_builder_documents" USING btree ("owner_id","group_id","version");--> statement-breakpoint
CREATE INDEX "resume_builder_documents_owner_created_idx" ON "resume_builder_documents" USING btree ("owner_id","created_at");