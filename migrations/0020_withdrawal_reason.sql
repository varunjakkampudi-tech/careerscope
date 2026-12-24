ALTER TABLE "lead_history" ADD COLUMN "withdrawal_changed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lead_history" ADD COLUMN "withdrawal" jsonb;--> statement-breakpoint
ALTER TABLE "saved_leads" ADD COLUMN "withdrawal" jsonb;--> statement-breakpoint
ALTER TABLE "lead_history" ADD CONSTRAINT "lead_history_withdrawal_valid" CHECK (("lead_history"."status" = 'withdrawn' OR "lead_history"."withdrawal" IS NULL) AND ("lead_history"."withdrawal" IS NULL OR (
        jsonb_typeof("lead_history"."withdrawal") = 'object'
        AND "lead_history"."withdrawal" ?& ARRAY['reason', 'note']
        AND ("lead_history"."withdrawal" - ARRAY['reason', 'note']::text[]) = '{}'::jsonb
        AND "lead_history"."withdrawal"->>'reason' IN ('accepted_other_offer', 'role_not_fit', 'compensation', 'location_or_remote', 'process_too_slow', 'no_longer_interested', 'other')
        AND jsonb_typeof("lead_history"."withdrawal"->'note') = 'string'
        AND length("lead_history"."withdrawal"->>'note') <= 500
      )));--> statement-breakpoint
ALTER TABLE "saved_leads" ADD CONSTRAINT "lead_withdrawal_valid" CHECK (("saved_leads"."status" = 'withdrawn' OR "saved_leads"."withdrawal" IS NULL) AND ("saved_leads"."withdrawal" IS NULL OR (
        jsonb_typeof("saved_leads"."withdrawal") = 'object'
        AND "saved_leads"."withdrawal" ?& ARRAY['reason', 'note']
        AND ("saved_leads"."withdrawal" - ARRAY['reason', 'note']::text[]) = '{}'::jsonb
        AND "saved_leads"."withdrawal"->>'reason' IN ('accepted_other_offer', 'role_not_fit', 'compensation', 'location_or_remote', 'process_too_slow', 'no_longer_interested', 'other')
        AND jsonb_typeof("saved_leads"."withdrawal"->'note') = 'string'
        AND length("saved_leads"."withdrawal"->>'note') <= 500
      )));