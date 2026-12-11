-- New tables only (the foreign key briefly locks boards); give up after 5 s rather than queue behind a long transaction.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TABLE "board_domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid,
	"host" text NOT NULL,
	"token" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"records" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"proven_at" timestamp with time zone,
	"unproven_since" timestamp with time zone,
	"added_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"checking_until" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"live_at" timestamp with time zone,
	"notified_at" timestamp with time zone,
	"notified_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_domains_board_id_unique" UNIQUE("board_id")
);
--> statement-breakpoint
CREATE TABLE "domain_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_domains" ADD CONSTRAINT "board_domains_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_domains_due" ON "board_domains" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "board_domains_host" ON "board_domains" USING btree ("host");--> statement-breakpoint
CREATE UNIQUE INDEX "board_domains_proven_host" ON "board_domains" USING btree ("host") WHERE "board_domains"."board_id" is not null and "board_domains"."proven_at" is not null;--> statement-breakpoint
CREATE INDEX "domain_changes_board" ON "domain_changes" USING btree ("board_id","created_at");--> statement-breakpoint
CREATE INDEX "domain_changes_user" ON "domain_changes" USING btree ("user_id","created_at");