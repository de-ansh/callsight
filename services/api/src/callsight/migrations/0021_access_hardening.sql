ALTER TABLE api_keys
    ADD COLUMN purpose TEXT NOT NULL DEFAULT 'workspace'
        CHECK (purpose IN ('workspace', 'import', 'read', 'export')),
    ADD COLUMN expires_at TIMESTAMPTZ,
    ADD CONSTRAINT admin_workspace_key CHECK (NOT admin OR purpose = 'workspace');

ALTER TABLE call_comments ADD COLUMN author_subject TEXT;
UPDATE call_comments SET author_subject = author WHERE author LIKE 'user:%';

-- Historical names are only safe to attribute if exactly one key has ever held the name.
WITH unique_keys AS (
    SELECT org_id, name, min(id::text) AS id FROM api_keys GROUP BY org_id, name HAVING count(*) = 1
)
UPDATE call_comments c SET author_subject = 'api-key:' || k.id
FROM unique_keys k WHERE c.org_id = k.org_id AND c.author = 'key:' || k.name;

WITH unique_keys AS (
    SELECT org_id, name, min(id::text) AS id FROM api_keys GROUP BY org_id, name HAVING count(*) = 1
)
UPDATE calls c SET review_assignee = 'api-key:' || k.id
FROM unique_keys k WHERE c.org_id = k.org_id AND c.review_assignee = 'key:' || k.name;

CREATE TABLE browser_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    api_key_id UUID REFERENCES api_keys(id) ON DELETE CASCADE,
    email TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    CHECK ((api_key_id IS NULL) <> (email IS NULL))
);
CREATE INDEX browser_sessions_expiry ON browser_sessions (expires_at);
