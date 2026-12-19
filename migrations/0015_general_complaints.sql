ALTER TABLE "moderated_subjects" DROP CONSTRAINT "moderated_subjects_type_valid";--> statement-breakpoint
ALTER TABLE "moderation_cases" DROP CONSTRAINT "moderation_cases_subject_type_valid";--> statement-breakpoint
ALTER TABLE "moderation_cases" DROP CONSTRAINT "moderation_cases_reason_valid";--> statement-breakpoint
ALTER TABLE "moderated_subjects" ADD CONSTRAINT "moderated_subjects_type_valid" CHECK ("moderated_subjects"."subject_type" IN ('job', 'profile', 'message', 'account', 'service', 'other'));--> statement-breakpoint
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_subject_type_valid" CHECK ("moderation_cases"."subject_type" IN ('job', 'profile', 'message', 'account', 'service', 'other'));--> statement-breakpoint
ALTER TABLE "moderation_cases" ADD CONSTRAINT "moderation_cases_reason_valid" CHECK ("moderation_cases"."reason" IN ('spam', 'scam', 'harassment', 'incorrect', 'duplicate', 'suspicious', 'complaint', 'other'));