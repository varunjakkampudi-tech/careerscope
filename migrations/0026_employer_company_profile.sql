ALTER TABLE "employers" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "employers" ADD COLUMN "industry" text;--> statement-breakpoint
ALTER TABLE "employers" ADD COLUMN "headquarters" text;--> statement-breakpoint
ALTER TABLE "employers" ADD COLUMN "website" text;--> statement-breakpoint
ALTER TABLE "employers" ADD CONSTRAINT "employers_description_bounded" CHECK (length("employers"."description") <= 2000);--> statement-breakpoint
ALTER TABLE "employers" ADD CONSTRAINT "employers_industry_bounded" CHECK ("employers"."industry" IS NULL OR length("employers"."industry") <= 120);--> statement-breakpoint
ALTER TABLE "employers" ADD CONSTRAINT "employers_headquarters_bounded" CHECK ("employers"."headquarters" IS NULL OR length("employers"."headquarters") <= 200);--> statement-breakpoint
ALTER TABLE "employers" ADD CONSTRAINT "employers_website_https_bounded" CHECK ("employers"."website" IS NULL OR (length("employers"."website") <= 500 AND "employers"."website" LIKE 'https://%'));