ALTER TABLE "content_entries" ADD COLUMN "snapshot_withdrawn" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Archiving withdraws the published snapshot, but until now that was only
-- implied by the archived status, so returning an archived entry to draft
-- made the snapshot public again. Record the withdrawal explicitly for
-- every currently archived entry that has a snapshot, before adding the
-- consistency constraint, so the migration applies to existing data and
-- those snapshots stay withdrawn when the entry returns to draft.
UPDATE "content_entries" SET "snapshot_withdrawn" = true
WHERE "status" = 'archived' AND "published_version" >= 1;--> statement-breakpoint
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_snapshot_withdrawal_consistent" CHECK (("content_entries"."status" <> 'archived' OR "content_entries"."published_version" = 0
          OR "content_entries"."snapshot_withdrawn")
        AND ("content_entries"."status" <> 'published' OR NOT "content_entries"."snapshot_withdrawn"));