-- Small changes on busy tables: give up after 5 s rather than queue behind long transactions (migrations run in one transaction, so LOCAL lasts until it ends).
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "deleted_boards" (
	"board_id" uuid PRIMARY KEY NOT NULL,
	"subscription_id" text,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_billing" ADD COLUMN "past_due_since" timestamp with time zone;