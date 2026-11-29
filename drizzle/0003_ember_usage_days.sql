ALTER TABLE ember_spend ADD COLUMN usage_day TEXT;
--> statement-breakpoint
ALTER TABLE ember_spend ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE ember_spend SET confirmed = 1 WHERE microdollars <> 320000;
