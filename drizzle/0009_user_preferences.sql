CREATE TYPE "public"."reading_goal" AS ENUM('entender', 'historias', 'classicos', 'brasileiros');--> statement-breakpoint
CREATE TYPE "public"."reading_level" AS ENUM('voltando', 'frequente', 'experiente');--> statement-breakpoint
CREATE TABLE "user_preferences" (
	"user_id" bigint PRIMARY KEY NOT NULL,
	"interests" text[] DEFAULT '{}' NOT NULL,
	"goal" "reading_goal",
	"level" "reading_level",
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;