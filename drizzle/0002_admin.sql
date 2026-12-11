ALTER TYPE "public"."request_status" ADD VALUE 'pending' BEFORE 'new';--> statement-breakpoint
-- Renamed by hand: drizzle-kit would drop and recreate the type, which fails on existing 'member' rows.
ALTER TYPE "public"."member_role" RENAME VALUE 'member' TO 'editor';--> statement-breakpoint
CREATE TABLE "activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"item_id" uuid,
	"request_id" uuid,
	"post_id" uuid,
	"actor_id" uuid,
	"kind" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" "member_role" DEFAULT 'editor' NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "members" ALTER COLUMN "role" SET DEFAULT 'editor';--> statement-breakpoint
ALTER TABLE "boards" ALTER COLUMN "settings" SET DEFAULT '{"sections":{"roadmap":true,"requests":true,"changelog":true},"showBugs":true,"showVotes":true,"showFilterCounts":false,"showAreas":true,"emailFooter":"minimal","requests":{"whoCanPost":"verified","suggestDuplicates":true,"duplicateMethod":"keywords","declineTemplates":[{"name":"Not a fit right now","body":"Thanks for taking the time to write this up. It isn’t a fit for us right now, so we’re not planning it. We read every request again each quarter, and this one stays on the list."},{"name":"Already possible: here’s how","body":"Good news: you can already do this. Here’s how: [steps]. If that doesn’t cover what you need, reply and tell us what’s missing."},{"name":"Out of scope","body":"This is outside what we’re building. We’d rather do a few things really well than many things halfway. Thanks for understanding."},{"name":"Needs more votes first","body":"We like this idea, but only a few people have asked so far. If more people vote for it, we’ll take another look."}]},"changelog":{"digest":"weekly","defaultArt":"shapes"}}'::jsonb;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "art" jsonb;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "author_id" uuid;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "type" "item_type" DEFAULT 'feature' NOT NULL;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "reply" text;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "reply_by_id" uuid;--> statement-breakpoint
ALTER TABLE "requests" ADD COLUMN "reply_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_invited_by_id_users_id_fk" FOREIGN KEY ("invited_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_item" ON "activity" USING btree ("item_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_request" ON "activity" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_post" ON "activity" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "invites_board_email_open" ON "invites" USING btree ("board_id",lower("email")) WHERE "invites"."accepted_at" is null;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_reply_by_id_users_id_fk" FOREIGN KEY ("reply_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;