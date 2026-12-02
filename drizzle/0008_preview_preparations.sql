ALTER TABLE browser_reviews ADD COLUMN preparation TEXT NOT NULL DEFAULT 'whole';
--> statement-breakpoint
DROP INDEX browser_review_workspace_file;
--> statement-breakpoint
CREATE UNIQUE INDEX browser_review_workspace_file
ON browser_reviews (workspace_id, source_id, preparation)
WHERE workspace_id IS NOT NULL;
