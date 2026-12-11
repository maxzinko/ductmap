CREATE TABLE "board_billing" (
	"board_id" uuid PRIMARY KEY NOT NULL,
	"comped" boolean DEFAULT false NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"trial_reminded_at" timestamp with time zone,
	"stripe_customer_id" text,
	"stripe_subscription_id" text,
	"status" text,
	"price" text,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_billing_stripe_customer_id_unique" UNIQUE("stripe_customer_id"),
	CONSTRAINT "board_billing_stripe_subscription_id_unique" UNIQUE("stripe_subscription_id")
);
--> statement-breakpoint
ALTER TABLE "board_billing" ADD CONSTRAINT "board_billing_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ductmap's own board (roadmap.ductmap.app) is Paid for free. Nothing happens where there's no such cloud board.
INSERT INTO "board_billing" ("board_id", "comped") SELECT "id", true FROM "boards" WHERE "slug" = 'roadmap' AND "plan" <> 'self' ON CONFLICT ("board_id") DO UPDATE SET "comped" = true;--> statement-breakpoint
UPDATE "boards" SET "plan" = 'paid' WHERE "slug" = 'roadmap' AND "plan" = 'free';
