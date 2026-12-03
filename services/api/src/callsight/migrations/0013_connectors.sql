-- Secrets other systems sign their webhooks with, per connector name: {"zoom": "<Zoom Secret Token>"}.
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS connector_secrets JSONB NOT NULL DEFAULT '{}';

-- Where an imported call came from in the other system (e.g. a Meet conference record), so a call
-- seen again on the next poll, or by a second connected person, is not imported twice.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS source_ref TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS calls_source_ref ON calls (org_id, source, source_ref) WHERE source_ref IS NOT NULL;

-- People who connected their Google account so Callsight can import their Meet transcripts.
CREATE TABLE IF NOT EXISTS google_connections (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id         UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    actor          TEXT NOT NULL,           -- who connected it, as in the audit log
    refresh_token  TEXT NOT NULL,           -- encrypted with a key derived from CALLSIGHT_SECRET_KEY
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_synced_at TIMESTAMPTZ,
    last_error     TEXT,
    UNIQUE (org_id, actor)
);
