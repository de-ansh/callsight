-- Review state stays with its call and is removed by the existing retention policy.
ALTER TABLE calls
    ADD COLUMN review_assignee TEXT,
    ADD COLUMN review_due_on DATE,
    ADD COLUMN reviewed_at TIMESTAMPTZ,
    ADD COLUMN reviewed_by TEXT;
