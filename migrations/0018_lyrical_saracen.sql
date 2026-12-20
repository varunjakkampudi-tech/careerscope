ALTER TABLE "run_events" ADD COLUMN "detail" jsonb;--> statement-breakpoint
ALTER TABLE "run_events" ADD CONSTRAINT "event_detail_bounded" CHECK ("run_events"."detail" IS NULL OR (jsonb_typeof("run_events"."detail") = 'object'
        AND octet_length("run_events"."detail"::text) <= 512));