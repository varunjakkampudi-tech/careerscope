CREATE TABLE "network_contacts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"company" text,
	"role" text,
	"relationship" text DEFAULT 'other' NOT NULL,
	"email" text,
	"profile_url" text,
	"last_contacted_on" date,
	"next_follow_up_on" date,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "network_contacts_name_bounded" CHECK (length(btrim("network_contacts"."name")) BETWEEN 1 AND 160),
	CONSTRAINT "network_contacts_relationship_valid" CHECK ("network_contacts"."relationship" IN ('recruiter', 'hiring_manager', 'mentor', 'peer', 'referrer', 'other')),
	CONSTRAINT "network_contacts_fields_bounded" CHECK (("network_contacts"."company" IS NULL OR length("network_contacts"."company") <= 200)
        AND ("network_contacts"."role" IS NULL OR length("network_contacts"."role") <= 160)
        AND ("network_contacts"."email" IS NULL OR length("network_contacts"."email") <= 254)
        AND ("network_contacts"."profile_url" IS NULL OR length("network_contacts"."profile_url") <= 2048)
        AND ("network_contacts"."note" IS NULL OR length("network_contacts"."note") <= 2000))
);
--> statement-breakpoint
ALTER TABLE "network_contacts" ADD CONSTRAINT "network_contacts_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "network_contacts_owner_name_company_unique" ON "network_contacts" USING btree ("owner_id",lower("name"),lower(coalesce("company", '')));--> statement-breakpoint
CREATE INDEX "network_contacts_owner_follow_up_idx" ON "network_contacts" USING btree ("owner_id","next_follow_up_on");