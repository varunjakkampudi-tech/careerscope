-- A recovery address must never be a sign-in address, and one address can recover only one
-- account. Clear stored recovery addresses that already break either rule before adding the
-- constraint and unique index, so the migration applies to existing data: first any address that
-- is a sign-in address (this account's own or another account's), then duplicates beyond the
-- earliest confirmed claim on each address. Affected owners can confirm a new recovery address.
UPDATE "users" SET "recovery_email" = NULL, "recovery_email_verified_at" = NULL
WHERE "recovery_email" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "users" AS "primary_owner"
    WHERE lower("primary_owner"."email") = lower("users"."recovery_email")
  );--> statement-breakpoint
UPDATE "users" SET "recovery_email" = NULL, "recovery_email_verified_at" = NULL
WHERE "id" IN (
  SELECT "id" FROM (
    SELECT "id",
           ROW_NUMBER() OVER (
             PARTITION BY lower("recovery_email")
             ORDER BY "recovery_email_verified_at" ASC NULLS LAST, "id" ASC
           ) AS "claim_rank"
    FROM "users"
    WHERE "recovery_email" IS NOT NULL
  ) AS "ranked"
  WHERE "claim_rank" > 1
);--> statement-breakpoint
CREATE UNIQUE INDEX "users_recovery_email_unique" ON "users" USING btree (lower("recovery_email")) WHERE "users"."recovery_email" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_recovery_email_not_primary" CHECK ("users"."recovery_email" IS NULL OR "users"."email" IS NULL OR lower("users"."recovery_email") <> lower("users"."email"));
