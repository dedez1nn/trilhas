ALTER TABLE "works" ADD COLUMN "search_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX "works_search_text_trgm" ON "works" USING gin ("search_text" gin_trgm_ops);