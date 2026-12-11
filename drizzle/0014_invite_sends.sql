-- The per-board daily invite limit counts sends here (a new table only: no locks on existing ones).
CREATE TABLE "invite_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "invite_sends_board" ON "invite_sends" USING btree ("board_id","created_at");