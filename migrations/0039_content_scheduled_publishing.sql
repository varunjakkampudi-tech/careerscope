ALTER TABLE "content_entries" DROP CONSTRAINT "content_entries_status_valid";--> statement-breakpoint
ALTER TABLE "content_entries" ADD COLUMN "scheduled_title" text;--> statement-breakpoint
ALTER TABLE "content_entries" ADD COLUMN "scheduled_summary" text;--> statement-breakpoint
ALTER TABLE "content_entries" ADD COLUMN "scheduled_meta_title" text;--> statement-breakpoint
ALTER TABLE "content_entries" ADD COLUMN "scheduled_meta_description" text;--> statement-breakpoint
ALTER TABLE "content_entries" ADD COLUMN "scheduled_sections" jsonb;--> statement-breakpoint
ALTER TABLE "content_entries" ADD COLUMN "scheduled_publish_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "content_entries_scheduled_publish_idx" ON "content_entries" USING btree ("scheduled_publish_at");--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_schedule_consistent" CHECK (("content_entries"."status" <> 'scheduled' AND "content_entries"."scheduled_publish_at" IS NULL
          AND "content_entries"."scheduled_title" IS NULL AND "content_entries"."scheduled_summary" IS NULL
          AND "content_entries"."scheduled_meta_title" IS NULL
          AND "content_entries"."scheduled_meta_description" IS NULL
          AND "content_entries"."scheduled_sections" IS NULL)
        OR ("content_entries"."status" = 'scheduled' AND "content_entries"."scheduled_publish_at" IS NOT NULL
          AND "content_entries"."scheduled_title" IS NOT NULL
          AND "content_entries"."scheduled_summary" IS NOT NULL
          AND "content_entries"."scheduled_meta_title" IS NOT NULL
          AND "content_entries"."scheduled_meta_description" IS NOT NULL
          AND "content_entries"."scheduled_sections" IS NOT NULL
          AND jsonb_typeof("content_entries"."scheduled_sections") = 'array'
          AND jsonb_array_length("content_entries"."scheduled_sections") BETWEEN 1 AND 20
          AND octet_length("content_entries"."scheduled_sections"::text) <= 262144));--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_status_valid" CHECK ("content_entries"."status" IN ('draft', 'in_review', 'scheduled', 'published', 'archived'));