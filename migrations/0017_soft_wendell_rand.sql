ALTER TABLE "interview_rounds" ADD COLUMN "feedback_outcome" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_rounds" ADD COLUMN "feedback_outcome_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_rounds" ADD COLUMN "feedback_strengths" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_rounds" ADD COLUMN "feedback_improvements" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_rounds" ADD COLUMN "feedback_follow_up_action" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_rounds" ADD COLUMN "feedback_follow_up_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "interview_rounds" ADD CONSTRAINT "interview_round_feedback_outcome_valid" CHECK ("interview_rounds"."feedback_outcome" IN ('pending', 'advanced', 'rejected', 'offer', 'no_decision'));--> statement-breakpoint
ALTER TABLE "interview_rounds" ADD CONSTRAINT "interview_round_feedback_bounded" CHECK (length("interview_rounds"."feedback_outcome_reason") <= 1000 AND length("interview_rounds"."feedback_strengths") <= 2000 AND length("interview_rounds"."feedback_improvements") <= 2000 AND length("interview_rounds"."feedback_follow_up_action") <= 500);--> statement-breakpoint
ALTER TABLE "interview_rounds" ADD CONSTRAINT "interview_round_feedback_follow_up_paired" CHECK ("interview_rounds"."feedback_follow_up_at" IS NULL OR length(btrim("interview_rounds"."feedback_follow_up_action")) > 0);