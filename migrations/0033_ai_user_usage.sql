CREATE TABLE "ai_user_usage" (
	"owner_id" uuid NOT NULL,
	"usage_day" date NOT NULL,
	"spent_micro_usd" integer DEFAULT 0 NOT NULL,
	"settled_attempts" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_user_usage_pkey" PRIMARY KEY("owner_id","usage_day"),
	CONSTRAINT "ai_user_usage_spent_bounded" CHECK ("ai_user_usage"."spent_micro_usd" BETWEEN 0 AND 1000000 AND "ai_user_usage"."settled_attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_user_usage" ADD CONSTRAINT "ai_user_usage_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;