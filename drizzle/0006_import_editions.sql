CREATE TYPE "public"."duplicate_status" AS ENUM('pending', 'merged', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."edition_source" AS ENUM('manual', 'google_books', 'open_library');--> statement-breakpoint
CREATE TABLE "work_duplicate_candidates" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "work_duplicate_candidates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"work_id" bigint NOT NULL,
	"candidate_work_id" bigint NOT NULL,
	"score" real NOT NULL,
	"reason" text NOT NULL,
	"status" "duplicate_status" DEFAULT 'pending' NOT NULL,
	"reviewed_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_duplicate_candidates_pair" UNIQUE("work_id","candidate_work_id"),
	CONSTRAINT "work_duplicate_candidates_distinct" CHECK ("work_duplicate_candidates"."work_id" <> "work_duplicate_candidates"."candidate_work_id")
);
--> statement-breakpoint
ALTER TABLE "editions" ADD COLUMN "subtitle" text;--> statement-breakpoint
ALTER TABLE "editions" ADD COLUMN "edition_note" text;--> statement-breakpoint
ALTER TABLE "editions" ADD COLUMN "published_year" smallint;--> statement-breakpoint
ALTER TABLE "editions" ADD COLUMN "source" "edition_source" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "editions" ADD COLUMN "google_books_id" text;--> statement-breakpoint
ALTER TABLE "editions" ADD COLUMN "openlibrary_edition_id" text;--> statement-breakpoint
ALTER TABLE "editions" ADD COLUMN "openlibrary_work_id" text;--> statement-breakpoint
ALTER TABLE "editions" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "work_duplicate_candidates" ADD CONSTRAINT "work_duplicate_candidates_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_duplicate_candidates" ADD CONSTRAINT "work_duplicate_candidates_candidate_work_id_works_id_fk" FOREIGN KEY ("candidate_work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_duplicate_candidates" ADD CONSTRAINT "work_duplicate_candidates_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "editions_work" ON "editions" USING btree ("work_id");--> statement-breakpoint
CREATE INDEX "editions_ol_work" ON "editions" USING btree ("openlibrary_work_id");--> statement-breakpoint
ALTER TABLE "editions" ADD CONSTRAINT "editions_google_books_id_unique" UNIQUE("google_books_id");--> statement-breakpoint
ALTER TABLE "editions" ADD CONSTRAINT "editions_openlibrary_edition_id_unique" UNIQUE("openlibrary_edition_id");