CREATE TYPE "public"."edge_source" AS ENUM('curator', 'community', 'series_metadata', 'llm');--> statement-breakpoint
CREATE TYPE "public"."edge_status" AS ENUM('proposed', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."edge_type" AS ENUM('prerequisite', 'deepens', 'counterpoint', 'same_universe', 'series_next');--> statement-breakpoint
CREATE TYPE "public"."reading_status" AS ENUM('want', 'reading', 'read', 'abandoned');--> statement-breakpoint
CREATE TABLE "authors" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "authors_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"openlibrary_id" text,
	CONSTRAINT "authors_openlibrary_id_unique" UNIQUE("openlibrary_id")
);
--> statement-breakpoint
CREATE TABLE "edge_votes" (
	"edge_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"vote" smallint NOT NULL,
	CONSTRAINT "edge_votes_edge_id_user_id_pk" PRIMARY KEY("edge_id","user_id"),
	CONSTRAINT "edge_votes_value" CHECK ("edge_votes"."vote" IN (-1, 1))
);
--> statement-breakpoint
CREATE TABLE "editions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "editions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"work_id" bigint NOT NULL,
	"isbn13" text,
	"lang" text NOT NULL,
	"title" text,
	"publisher" text,
	"page_count" integer,
	"cover_url" text,
	CONSTRAINT "editions_isbn13_unique" UNIQUE("isbn13")
);
--> statement-breakpoint
CREATE TABLE "reading_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reading_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" bigint NOT NULL,
	"work_id" bigint NOT NULL,
	"edition_id" bigint,
	"status" "reading_status" NOT NULL,
	"rating" smallint,
	"started_at" date,
	"finished_at" date,
	"review" text,
	"imported_from" text,
	CONSTRAINT "reading_entries_user_work" UNIQUE("user_id","work_id"),
	CONSTRAINT "reading_entries_rating_range" CHECK ("reading_entries"."rating" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE "themes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "themes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"parent_id" bigint,
	CONSTRAINT "themes_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "track_items" (
	"track_id" bigint NOT NULL,
	"work_id" bigint NOT NULL,
	"stage" smallint NOT NULL,
	"is_optional" boolean DEFAULT false NOT NULL,
	"note" text,
	CONSTRAINT "track_items_track_id_work_id_pk" PRIMARY KEY("track_id","work_id")
);
--> statement-breakpoint
CREATE TABLE "tracks" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tracks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"theme_id" bigint NOT NULL,
	"author_id" bigint,
	"forked_from_id" bigint,
	"is_official" boolean DEFAULT false NOT NULL,
	"is_public" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tracks_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "user_tracks" (
	"user_id" bigint NOT NULL,
	"track_id" bigint NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"target_end" date,
	CONSTRAINT "user_tracks_user_id_track_id_pk" PRIMARY KEY("user_id","track_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "users_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"username" text NOT NULL,
	"display_name" text,
	"pages_per_week" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "work_authors" (
	"work_id" bigint NOT NULL,
	"author_id" bigint NOT NULL,
	CONSTRAINT "work_authors_work_id_author_id_pk" PRIMARY KEY("work_id","author_id")
);
--> statement-breakpoint
CREATE TABLE "work_edges" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "work_edges_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"from_work_id" bigint NOT NULL,
	"to_work_id" bigint NOT NULL,
	"type" "edge_type" NOT NULL,
	"theme_id" bigint,
	"status" "edge_status" DEFAULT 'proposed' NOT NULL,
	"source" "edge_source" NOT NULL,
	"rationale" text,
	"proposed_by" bigint,
	"reviewed_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_edges_unique" UNIQUE NULLS NOT DISTINCT("from_work_id","to_work_id","type","theme_id"),
	CONSTRAINT "work_edges_no_self_loop" CHECK ("work_edges"."from_work_id" <> "work_edges"."to_work_id")
);
--> statement-breakpoint
CREATE TABLE "work_themes" (
	"work_id" bigint NOT NULL,
	"theme_id" bigint NOT NULL,
	"difficulty" smallint NOT NULL,
	"relevance" smallint DEFAULT 3 NOT NULL,
	CONSTRAINT "work_themes_work_id_theme_id_pk" PRIMARY KEY("work_id","theme_id"),
	CONSTRAINT "work_themes_difficulty_range" CHECK ("work_themes"."difficulty" BETWEEN 1 AND 5),
	CONSTRAINT "work_themes_relevance_range" CHECK ("work_themes"."relevance" BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE TABLE "works" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "works_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"original_lang" text,
	"first_published" smallint,
	"description" text,
	"page_count" integer,
	"is_fiction" boolean,
	"openlibrary_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "works_slug_unique" UNIQUE("slug"),
	CONSTRAINT "works_openlibrary_id_unique" UNIQUE("openlibrary_id")
);
--> statement-breakpoint
ALTER TABLE "edge_votes" ADD CONSTRAINT "edge_votes_edge_id_work_edges_id_fk" FOREIGN KEY ("edge_id") REFERENCES "public"."work_edges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edge_votes" ADD CONSTRAINT "edge_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editions" ADD CONSTRAINT "editions_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_entries" ADD CONSTRAINT "reading_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_entries" ADD CONSTRAINT "reading_entries_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_entries" ADD CONSTRAINT "reading_entries_edition_id_editions_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."editions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "themes" ADD CONSTRAINT "themes_parent_id_themes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."themes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "track_items" ADD CONSTRAINT "track_items_track_id_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."tracks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "track_items" ADD CONSTRAINT "track_items_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_forked_from_id_tracks_id_fk" FOREIGN KEY ("forked_from_id") REFERENCES "public"."tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_tracks" ADD CONSTRAINT "user_tracks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_tracks" ADD CONSTRAINT "user_tracks_track_id_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."tracks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_authors" ADD CONSTRAINT "work_authors_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_authors" ADD CONSTRAINT "work_authors_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_edges" ADD CONSTRAINT "work_edges_from_work_id_works_id_fk" FOREIGN KEY ("from_work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_edges" ADD CONSTRAINT "work_edges_to_work_id_works_id_fk" FOREIGN KEY ("to_work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_edges" ADD CONSTRAINT "work_edges_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_edges" ADD CONSTRAINT "work_edges_proposed_by_users_id_fk" FOREIGN KEY ("proposed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_edges" ADD CONSTRAINT "work_edges_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_themes" ADD CONSTRAINT "work_themes_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_themes" ADD CONSTRAINT "work_themes_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_edges_to_approved" ON "work_edges" USING btree ("to_work_id") WHERE "work_edges"."status" = 'approved';--> statement-breakpoint
CREATE INDEX "work_edges_from_approved" ON "work_edges" USING btree ("from_work_id") WHERE "work_edges"."status" = 'approved';