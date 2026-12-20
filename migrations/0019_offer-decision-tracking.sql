ALTER TABLE "offers" ADD COLUMN "lead_id" uuid;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN "decision_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN "decision_deadline" date;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN "negotiation_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_lead_id_saved_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."saved_leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offers_lead_idx" ON "offers" USING btree ("lead_id");--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_decision_status_valid" CHECK ("offers"."decision_status" IN ('pending', 'negotiating', 'accepted', 'declined'));--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_negotiation_note_bounded" CHECK (length("offers"."negotiation_note") <= 1000);