CREATE TABLE "offers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"label" text NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"components" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offers_label_bounded" CHECK (length(btrim("offers"."label")) BETWEEN 1 AND 120),
	CONSTRAINT "offers_currency_code" CHECK ("offers"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "offers_components_object" CHECK (jsonb_typeof("offers"."components") = 'object')
);
--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offers_owner_created_idx" ON "offers" USING btree ("owner_id","created_at");