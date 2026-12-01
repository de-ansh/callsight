-- Rep conversation stats and call score (see callsight/scorecard.py). NULL for calls analyzed
-- before this existed, until they are re-analyzed.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS stats JSONB;
