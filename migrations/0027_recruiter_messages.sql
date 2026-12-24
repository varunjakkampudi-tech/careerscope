CREATE TABLE "recruiter_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"invitation_id" uuid NOT NULL,
	"sender_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiter_messages_body_bounded" CHECK (length(btrim("recruiter_messages"."body")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "recruiter_messages" ADD CONSTRAINT "recruiter_messages_invitation_id_recruiter_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."recruiter_invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiter_messages" ADD CONSTRAINT "recruiter_messages_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recruiter_messages_invitation_idx" ON "recruiter_messages" USING btree ("invitation_id","created_at");--> statement-breakpoint
CREATE INDEX "recruiter_messages_sender_idx" ON "recruiter_messages" USING btree ("sender_id","created_at");