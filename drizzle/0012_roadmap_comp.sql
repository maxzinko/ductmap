-- Before billing turns on: Ductmap's own board (roadmap.ductmap.app) is Paid for free, as 0006 set it. Said again so the
-- trial backfill (billing.ts `backfillTrials`) can never take it for a board without a plan. Nothing happens where
-- there's no such cloud board.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
INSERT INTO "board_billing" ("board_id", "comped") SELECT "id", true FROM "boards" WHERE "slug" = 'roadmap' AND "plan" <> 'self' ON CONFLICT ("board_id") DO UPDATE SET "comped" = true;--> statement-breakpoint
UPDATE "boards" SET "plan" = 'paid' WHERE "slug" = 'roadmap' AND "plan" = 'free';
