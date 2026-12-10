CREATE TABLE connector_import_rejections (
    id           BIGSERIAL PRIMARY KEY,
    org_id       UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    source       TEXT NOT NULL,
    failure_code TEXT NOT NULL CHECK (failure_code IN ('invalid_payload', 'unsafe_recording_url', 'invalid_transcript')),
    occurred_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX connector_import_rejections_org_recent_idx
    ON connector_import_rejections (org_id, occurred_at DESC, id DESC);
