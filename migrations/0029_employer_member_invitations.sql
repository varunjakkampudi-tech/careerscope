CREATE TABLE "employer_member_invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"employer_id" uuid NOT NULL,
	"invited_user_id" uuid NOT NULL,
	"invited_by" uuid,
	"team_role" text DEFAULT 'viewer' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employer_member_invitations_role_valid" CHECK ("employer_member_invitations"."team_role" IN ('viewer', 'recruiter', 'admin', 'owner')),
	CONSTRAINT "employer_member_invitations_status_valid" CHECK ("employer_member_invitations"."status" IN ('pending', 'accepted', 'declined', 'revoked', 'expired')),
	CONSTRAINT "employer_member_invitations_expiry_after_creation" CHECK ("employer_member_invitations"."expires_at" > "employer_member_invitations"."created_at"),
	CONSTRAINT "employer_member_invitations_response_consistent" CHECK (("employer_member_invitations"."status" = 'pending' AND "employer_member_invitations"."responded_at" IS NULL)
        OR ("employer_member_invitations"."status" <> 'pending' AND "employer_member_invitations"."responded_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "employer_member_invitations" ADD CONSTRAINT "employer_member_invitations_employer_id_employers_id_fk" FOREIGN KEY ("employer_id") REFERENCES "public"."employers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employer_member_invitations" ADD CONSTRAINT "employer_member_invitations_invited_user_id_users_id_fk" FOREIGN KEY ("invited_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employer_member_invitations" ADD CONSTRAINT "employer_member_invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "employer_member_invitations_pending_unique" ON "employer_member_invitations" USING btree ("employer_id","invited_user_id") WHERE "employer_member_invitations"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "employer_member_invitations_invited_idx" ON "employer_member_invitations" USING btree ("invited_user_id","status");--> statement-breakpoint
CREATE INDEX "employer_member_invitations_employer_idx" ON "employer_member_invitations" USING btree ("employer_id","status");