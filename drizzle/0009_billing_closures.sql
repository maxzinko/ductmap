-- Nullable columns and small tables only; give up after 5 s rather than queue behind a long transaction.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "billing_closures" (
	"subscription_id" text PRIMARY KEY NOT NULL,
	"board_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"armed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tried_at" timestamp with time zone,
	"last_error" text,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "board_billing" ADD COLUMN "reconciled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_billing" ADD COLUMN "mismatch_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deleted_boards" ADD COLUMN "stripe_customer_id" text;--> statement-breakpoint
ALTER TABLE "deleted_boards" ADD COLUMN "reconciled_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "billing_closures_pending" ON "billing_closures" USING btree ("armed_at") WHERE "billing_closures"."done_at" is null;--> statement-breakpoint
CREATE INDEX "deleted_boards_customer" ON "deleted_boards" USING btree ("stripe_customer_id");