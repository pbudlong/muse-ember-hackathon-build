CREATE TABLE storage_file_evidence (
  assessment_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  status TEXT NOT NULL,
  result TEXT,
  PRIMARY KEY (assessment_id, file_id),
  FOREIGN KEY (assessment_id) REFERENCES storage_assessments(id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX storage_file_evidence_age ON storage_file_evidence (created);
