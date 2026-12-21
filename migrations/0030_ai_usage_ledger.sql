CREATE TABLE "ai_usage_ledger" (
	"id" uuid PRIMARY KEY NOT NULL,
	"feature" text NOT NULL,
	"model" text,
	"outcome" text NOT NULL,
	"attempts" integer NOT NULL,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"cost_micro_usd" integer NOT NULL,
	"cost_source" text NOT NULL,
	"spent_after_micro_usd" integer NOT NULL,
	"remaining_after_micro_usd" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_ledger_feature_bounded" CHECK ("ai_usage_ledger"."feature" ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
	CONSTRAINT "ai_usage_ledger_outcome_valid" CHECK ("ai_usage_ledger"."outcome" IN ('ok', 'disabled', 'invalid-config', 'invalid-request', 'input-too-large', 'budget-exhausted', 'unavailable', 'timeout', 'provider-error', 'invalid-response')),
	CONSTRAINT "ai_usage_ledger_attempts_bounded" CHECK ("ai_usage_ledger"."attempts" BETWEEN 1 AND 10),
	CONSTRAINT "ai_usage_ledger_cost_bounded" CHECK ("ai_usage_ledger"."cost_micro_usd" BETWEEN 0 AND 1000000
        AND "ai_usage_ledger"."spent_after_micro_usd" BETWEEN 0 AND 1000000
        AND "ai_usage_ledger"."remaining_after_micro_usd" BETWEEN 0 AND 1000000),
	CONSTRAINT "ai_usage_ledger_cost_source_valid" CHECK ("ai_usage_ledger"."cost_source" IN ('provider', 'estimate', 'mixed', 'none'))
);
--> statement-breakpoint
CREATE INDEX "ai_usage_ledger_created_idx" ON "ai_usage_ledger" USING btree ("created_at");