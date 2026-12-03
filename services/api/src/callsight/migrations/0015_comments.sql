-- Coaching comments, each on one transcript line (segments.idx) of a call.
CREATE TABLE IF NOT EXISTS call_comments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id      UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    call_id     UUID NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
    segment_idx INT NOT NULL,
    author      TEXT NOT NULL,              -- the actor, as in the audit log
    body        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_comments_call ON call_comments (call_id, segment_idx, created_at);
