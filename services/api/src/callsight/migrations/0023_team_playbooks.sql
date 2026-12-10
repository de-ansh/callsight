-- One versioned, workspace-wide custom playbook. Calls store the version and full scored
-- rubric snapshot in stats so later edits do not rewrite earlier coaching results.
ALTER TABLE orgs ADD COLUMN scorecard_playbook JSONB;
ALTER TABLE orgs ADD COLUMN scorecard_playbook_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE call_playbook_reviews (
    org_id UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    call_id UUID NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
    playbook_version INTEGER NOT NULL,
    criterion_key TEXT NOT NULL,
    rating TEXT NOT NULL CHECK (rating IN ('met', 'partially_met', 'not_met', 'not_applicable')),
    note TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (call_id, playbook_version, criterion_key)
);

CREATE INDEX call_playbook_reviews_org_call_idx ON call_playbook_reviews (org_id, call_id);
