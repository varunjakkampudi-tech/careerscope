CREATE TABLE "application_stages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_stages_name_bounded" CHECK (length(btrim("application_stages"."name")) BETWEEN 1 AND 40),
	CONSTRAINT "application_stages_name_not_reserved" CHECK (lower(btrim("application_stages"."name")) NOT IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'archived')),
	CONSTRAINT "application_stages_position_bounded" CHECK ("application_stages"."position" BETWEEN 0 AND 100)
);
--> statement-breakpoint
ALTER TABLE "saved_leads" ADD COLUMN "custom_stage_id" uuid;--> statement-breakpoint
ALTER TABLE "application_stages" ADD CONSTRAINT "application_stages_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "application_stages_owner_name_unique" ON "application_stages" USING btree ("owner_id",lower(btrim("name")));--> statement-breakpoint
CREATE INDEX "application_stages_owner_position_idx" ON "application_stages" USING btree ("owner_id","position");--> statement-breakpoint
ALTER TABLE "saved_leads" ADD CONSTRAINT "saved_leads_custom_stage_id_application_stages_id_fk" FOREIGN KEY ("custom_stage_id") REFERENCES "public"."application_stages"("id") ON DELETE set null ON UPDATE no action;