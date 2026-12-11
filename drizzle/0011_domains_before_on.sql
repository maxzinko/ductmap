-- Two nullable columns on a small table; give up after 5 s rather than queue behind a long transaction.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "board_domains" ADD COLUMN "dns_silent_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_domains" ADD COLUMN "release_failing_since" timestamp with time zone;
