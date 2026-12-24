-- Unified notification spine: notification_events becomes the single event
-- store for every kind and channel. Existing in-app interview reminders are
-- backfilled as interview events (preserving id, read and retired state)
-- before the legacy table is dropped. The dedupe key and payload reminderAt
-- use the database's own timestamp text/epoch rendering so microsecond
-- precision survives and generator passes dedupe against backfilled rows.
ALTER TABLE "notification_deliveries" DROP CONSTRAINT "notification_deliveries_status_check";--> statement-breakpoint
ALTER TABLE "notification_events" DROP CONSTRAINT "notification_events_kind_check";--> statement-breakpoint
ALTER TABLE "notification_events" ADD COLUMN "dedupe_key" text;--> statement-breakpoint
ALTER TABLE "notification_events" ADD COLUMN "read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_events" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "interview_email_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "job_match_in_app_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "job_match_email_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "application_in_app_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "application_email_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "time_zone" text DEFAULT 'Asia/Kolkata' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "quiet_hours_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "quiet_hours_start" text DEFAULT '22:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "quiet_hours_end" text DEFAULT '07:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "digest_mode" text DEFAULT 'immediate' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "digest_time" text DEFAULT '08:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "job_match_threshold_percent" integer DEFAULT 70 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_event_owner_dedupe" ON "notification_events" USING btree ("owner_id","dedupe_key") WHERE "notification_events"."dedupe_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notification_event_owner_created" ON "notification_events" USING btree ("owner_id","created_at","id");--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_status_check" CHECK ("notification_deliveries"."status" IN ('pending', 'sending', 'delivered', 'dead_letter', 'held', 'digested'));--> statement-breakpoint
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_dedupe_key_check" CHECK ("notification_events"."dedupe_key" IS NULL OR length("notification_events"."dedupe_key") BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_kind_check" CHECK ("notification_events"."kind" IN ('security', 'application', 'interview', 'job_match', 'digest', 'marketing'));--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_locale_check" CHECK ("notification_preferences"."locale" IN ('en', 'te', 'hi'));--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_time_zone_check" CHECK (length(btrim("notification_preferences"."time_zone")) BETWEEN 1 AND 64);--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_quiet_hours_check" CHECK ("notification_preferences"."quiet_hours_start" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "notification_preferences"."quiet_hours_end" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_digest_check" CHECK ("notification_preferences"."digest_mode" IN ('immediate', 'daily') AND "notification_preferences"."digest_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_threshold_check" CHECK ("notification_preferences"."job_match_threshold_percent" BETWEEN 0 AND 100);--> statement-breakpoint
INSERT INTO "notification_events" (id, owner_id, kind, template, locale, payload, dedupe_key, created_at, read_at, retired_at)
SELECT notification.id, notification.owner_id, 'interview', 'interview_reminder',
  COALESCE((SELECT preference.locale FROM "notification_preferences" preference WHERE preference.owner_id = notification.owner_id), 'en'),
  jsonb_build_object('roundId', notification.round_id::text, 'leadId', round.lead_id::text, 'reminderAt', notification.reminder_at::text, 'reminderEpoch', extract(epoch FROM notification.reminder_at)::text),
  'interview:' || notification.round_id::text || ':' || extract(epoch FROM notification.reminder_at)::text,
  notification.created_at, notification.read_at, notification.retired_at
FROM "in_app_notifications" notification
JOIN "interview_rounds" round ON round.owner_id = notification.owner_id AND round.id = notification.round_id
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "notification_deliveries" (event_id, channel, status, attempts, available_at, delivered_at)
SELECT notification.id, 'in_app', 'delivered', 1, notification.created_at, notification.created_at
FROM "in_app_notifications" notification
JOIN "notification_events" event ON event.id = notification.id
ON CONFLICT (event_id, channel) DO NOTHING;--> statement-breakpoint
ALTER TABLE "in_app_notifications" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "in_app_notifications" CASCADE;
