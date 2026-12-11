CREATE TYPE "public"."changelog_emails" AS ENUM('every', 'weekly', 'never');--> statement-breakpoint
CREATE TYPE "public"."item_type" AS ENUM('feature', 'bug');--> statement-breakpoint
CREATE TYPE "public"."plan" AS ENUM('self', 'free', 'paid');--> statement-breakpoint
CREATE TYPE "public"."post_status" AS ENUM('draft', 'scheduled', 'published');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('new', 'review', 'accepted', 'declined', 'merged');--> statement-breakpoint
CREATE TYPE "public"."status_color" AS ENUM('gray', 'violet', 'blue', 'cyan', 'green', 'amber', 'orange', 'pink');--> statement-breakpoint
CREATE TYPE "public"."status_kind" AS ENUM('backlog', 'planned', 'progress', 'done');--> statement-breakpoint
CREATE TYPE "public"."target_kind" AS ENUM('none', 'soon', 'month', 'quarter');--> statement-breakpoint
CREATE TYPE "public"."visibility" AS ENUM('public', 'team');--> statement-breakpoint
CREATE TABLE "areas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "boards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"tagline" text,
	"website_url" text,
	"brand_color" text DEFAULT '#5a3cf0' NOT NULL,
	"logo_url" text,
	"custom_domain" text,
	"plan" "plan" DEFAULT 'self' NOT NULL,
	"settings" jsonb DEFAULT '{"sections":{"roadmap":true,"requests":true,"changelog":true},"showBugs":true,"showVotes":true,"showFilterCounts":false,"showAreas":true,"emailFooter":"minimal"}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boards_slug_unique" UNIQUE("slug"),
	CONSTRAINT "boards_custom_domain_unique" UNIQUE("custom_domain")
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"type" "item_type" DEFAULT 'feature' NOT NULL,
	"status_id" uuid NOT NULL,
	"area_id" uuid,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"target_kind" "target_kind" DEFAULT 'none' NOT NULL,
	"target_value" text,
	"visibility" "visibility" DEFAULT 'public' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"shipped_on" date,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "post_items" (
	"post_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	CONSTRAINT "post_items_post_id_item_id_pk" PRIMARY KEY("post_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"version" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "post_status" DEFAULT 'draft' NOT NULL,
	"publish_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" "request_status" DEFAULT 'new' NOT NULL,
	"author_id" uuid,
	"item_id" uuid,
	"merged_into_id" uuid,
	"decline_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "statuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"kind" "status_kind" NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"color" "status_color" NOT NULL,
	"position" integer NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"visitor_id" uuid PRIMARY KEY NOT NULL,
	"board_id" uuid NOT NULL,
	"updates" boolean DEFAULT true NOT NULL,
	"changelog" "changelog_emails" DEFAULT 'never' NOT NULL,
	"unsubscribed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "visitors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"visitor_id" uuid NOT NULL,
	"request_id" uuid,
	"item_id" uuid,
	"confirmed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "votes_one_target" CHECK (("votes"."request_id" is null) <> ("votes"."item_id" is null))
);
--> statement-breakpoint
ALTER TABLE "areas" ADD CONSTRAINT "areas_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_status_id_statuses_id_fk" FOREIGN KEY ("status_id") REFERENCES "public"."statuses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_items" ADD CONSTRAINT "post_items_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_items" ADD CONSTRAINT "post_items_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_author_id_visitors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."visitors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statuses" ADD CONSTRAINT "statuses_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_visitor_id_visitors_id_fk" FOREIGN KEY ("visitor_id") REFERENCES "public"."visitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_visitor_id_visitors_id_fk" FOREIGN KEY ("visitor_id") REFERENCES "public"."visitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "areas_board_name" ON "areas" USING btree ("board_id",lower("name"));--> statement-breakpoint
CREATE INDEX "items_board_status" ON "items" USING btree ("board_id","status_id","position");--> statement-breakpoint
CREATE INDEX "posts_board_published" ON "posts" USING btree ("board_id","published_at");--> statement-breakpoint
CREATE INDEX "requests_board_status" ON "requests" USING btree ("board_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "statuses_board_kind" ON "statuses" USING btree ("board_id","kind");--> statement-breakpoint
CREATE INDEX "subscriptions_board" ON "subscriptions" USING btree ("board_id");--> statement-breakpoint
CREATE UNIQUE INDEX "visitors_board_email" ON "visitors" USING btree ("board_id",lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "votes_visitor_request" ON "votes" USING btree ("visitor_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "votes_visitor_item" ON "votes" USING btree ("visitor_id","item_id");--> statement-breakpoint
CREATE INDEX "votes_request" ON "votes" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "votes_item" ON "votes" USING btree ("item_id");