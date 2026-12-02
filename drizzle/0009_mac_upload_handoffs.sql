CREATE TABLE mac_upload_handoffs (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  ticket_until INTEGER NOT NULL,
  uploader_hash TEXT,
  upload_until INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX mac_upload_handoffs_workspace_file ON mac_upload_handoffs (workspace_id, source_id);
