-- Deals: what a series of calls is about. Created by hand, or imported from a CRM (source = 'hubspot',
-- crm_ref = the CRM's id) so a re-sync updates instead of duplicating.
CREATE TABLE IF NOT EXISTS deals (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id     UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    stage      TEXT,
    amount     NUMERIC,
    source     TEXT NOT NULL DEFAULT 'manual',
    crm_ref    TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS deals_crm_ref ON deals (org_id, source, crm_ref) WHERE crm_ref IS NOT NULL;

ALTER TABLE calls ADD COLUMN IF NOT EXISTS deal_id UUID REFERENCES deals(id) ON DELETE SET NULL;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS crm_note_ref TEXT;  -- the note logged on the CRM deal for this call
CREATE INDEX IF NOT EXISTS calls_deal ON calls (deal_id) WHERE deal_id IS NOT NULL;
