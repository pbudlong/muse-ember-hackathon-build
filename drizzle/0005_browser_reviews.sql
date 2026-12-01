CREATE TABLE browser_reviews (
  id TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  name TEXT NOT NULL,
  source_id TEXT,
  size INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  upload_id TEXT NOT NULL,
  status TEXT NOT NULL,
  meta_file_id TEXT,
  lease_until INTEGER,
  result TEXT
);
