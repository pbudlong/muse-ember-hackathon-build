CREATE TABLE reviews (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL,
  created INTEGER NOT NULL,
  lease TEXT,
  lease_until INTEGER,
  duration_ms INTEGER,
  draft TEXT,
  trace TEXT,
  result TEXT,
  still BLOB,
  message TEXT
);
--> statement-breakpoint
CREATE INDEX reviews_work_queue ON reviews (status, created, lease_until);
--> statement-breakpoint
CREATE TABLE ember_spend (
  review_id TEXT PRIMARY KEY NOT NULL,
  microdollars INTEGER NOT NULL
);
