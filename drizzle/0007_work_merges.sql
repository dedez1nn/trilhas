CREATE TABLE "work_merges" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "work_merges_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kept_work_id" bigint NOT NULL,
	"removed_work_id" bigint NOT NULL,
	"removed_slug" text NOT NULL,
	"removed_title" text NOT NULL,
	"summary" jsonb NOT NULL,
	"merged_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_slug_redirects" (
	"slug" text PRIMARY KEY NOT NULL,
	"work_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_merges" ADD CONSTRAINT "work_merges_kept_work_id_works_id_fk" FOREIGN KEY ("kept_work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_merges" ADD CONSTRAINT "work_merges_merged_by_users_id_fk" FOREIGN KEY ("merged_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_slug_redirects" ADD CONSTRAINT "work_slug_redirects_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;