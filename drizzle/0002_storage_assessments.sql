CREATE TABLE storage_assessments (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  created INTEGER NOT NULL,
  status TEXT NOT NULL,
  baseline TEXT NOT NULL,
  lease TEXT,
  lease_until INTEGER,
  progress TEXT,
  result TEXT
);
