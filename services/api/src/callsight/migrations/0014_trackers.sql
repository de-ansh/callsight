-- Trackers: named lists of phrases an organization watches for on every call ("security review",
-- "discount"). Matched when calls are read, so a new tracker covers past calls too.
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS trackers JSONB NOT NULL DEFAULT '[]';
