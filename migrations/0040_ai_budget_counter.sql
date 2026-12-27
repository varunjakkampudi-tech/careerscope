CREATE TABLE "ai_budget_counter" (
	"id" integer PRIMARY KEY NOT NULL,
	"spent_micro_usd" integer DEFAULT 0 NOT NULL,
	"settled_attempts" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_budget_counter_singleton" CHECK ("ai_budget_counter"."id" = 1),
	CONSTRAINT "ai_budget_counter_spent_bounded" CHECK ("ai_budget_counter"."spent_micro_usd" BETWEEN 0 AND 1000000 AND "ai_budget_counter"."settled_attempts" >= 0)
);
--> statement-breakpoint
INSERT INTO "ai_budget_counter" ("id", "spent_micro_usd", "settled_attempts")
SELECT 1,
	LEAST(1000000, COALESCE(sum("cost_micro_usd"), 0))::integer,
	count(*)::integer
FROM "ai_usage_ledger";
