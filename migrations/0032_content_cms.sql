CREATE TABLE "content_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"meta_title" text NOT NULL,
	"meta_description" text NOT NULL,
	"sections" jsonb NOT NULL,
	"published_title" text,
	"published_summary" text,
	"published_meta_title" text,
	"published_meta_description" text,
	"published_sections" jsonb,
	"published_version" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"author_id" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_entries_slug_valid" CHECK ("content_entries"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("content_entries"."slug") <= 80),
	CONSTRAINT "content_entries_status_valid" CHECK ("content_entries"."status" IN ('draft', 'in_review', 'published', 'archived')),
	CONSTRAINT "content_entries_title_bounded" CHECK (length(btrim("content_entries"."title")) BETWEEN 1 AND 160),
	CONSTRAINT "content_entries_summary_bounded" CHECK (length(btrim("content_entries"."summary")) BETWEEN 1 AND 400),
	CONSTRAINT "content_entries_meta_bounded" CHECK (length(btrim("content_entries"."meta_title")) BETWEEN 1 AND 70
        AND length(btrim("content_entries"."meta_description")) BETWEEN 1 AND 200),
	CONSTRAINT "content_entries_sections_bounded" CHECK (jsonb_typeof("content_entries"."sections") = 'array'
        AND jsonb_array_length("content_entries"."sections") BETWEEN 1 AND 20
        AND octet_length("content_entries"."sections"::text) <= 262144),
	CONSTRAINT "content_entries_snapshot_consistent" CHECK (("content_entries"."published_version" = 0 AND "content_entries"."published_at" IS NULL
          AND "content_entries"."published_title" IS NULL AND "content_entries"."published_summary" IS NULL
          AND "content_entries"."published_meta_title" IS NULL AND "content_entries"."published_meta_description" IS NULL
          AND "content_entries"."published_sections" IS NULL)
        OR ("content_entries"."published_version" >= 1 AND "content_entries"."published_at" IS NOT NULL
          AND "content_entries"."published_title" IS NOT NULL AND "content_entries"."published_summary" IS NOT NULL
          AND "content_entries"."published_meta_title" IS NOT NULL
          AND "content_entries"."published_meta_description" IS NOT NULL
          AND "content_entries"."published_sections" IS NOT NULL
          AND jsonb_typeof("content_entries"."published_sections") = 'array'))
);
--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_entries_slug_unique" ON "content_entries" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "content_entries_status_updated_idx" ON "content_entries" USING btree ("status","updated_at");