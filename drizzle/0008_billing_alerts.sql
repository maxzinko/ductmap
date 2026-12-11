-- A new table only, so nothing else is locked; the limit keeps a migration from queueing behind a long transaction.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "billing_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"board_id" uuid,
	"subscription_id" text,
	"invoice_id" text,
	"amount" integer,
	"currency" text,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_alerts_key_unique" UNIQUE("key")
);
