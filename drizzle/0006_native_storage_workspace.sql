CREATE TABLE native_storage_workspaces (
  id TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  inventory TEXT NOT NULL
);
--> statement-breakpoint
ALTER TABLE browser_reviews ADD COLUMN workspace_id TEXT;
--> statement-breakpoint
ALTER TABLE browser_reviews ADD COLUMN expected_sha256 TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX browser_review_workspace_file
ON browser_reviews (workspace_id, source_id)
WHERE workspace_id IS NOT NULL;
