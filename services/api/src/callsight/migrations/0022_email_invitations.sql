CREATE TABLE IF NOT EXISTS workspace_members (
    org_id      UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    email       TEXT NOT NULL CHECK (email = lower(email)),
    role        TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
    invited_by  TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at  TIMESTAMPTZ,
    PRIMARY KEY (org_id, email)
);

CREATE INDEX IF NOT EXISTS workspace_members_email_idx
    ON workspace_members (email) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS workspace_invitations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id      UUID NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    email       TEXT NOT NULL CHECK (email = lower(email)),
    role        TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
    token_hash  TEXT NOT NULL UNIQUE,
    invited_by  TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    revoked_at  TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS workspace_invitations_pending_idx
    ON workspace_invitations (org_id, email)
    WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS email_login_tokens (
    token_hash       TEXT PRIMARY KEY,
    email            TEXT NOT NULL CHECK (email = lower(email)),
    org_id           UUID REFERENCES orgs(id) ON DELETE CASCADE,
    platform_admin   BOOLEAN NOT NULL DEFAULT false,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at       TIMESTAMPTZ NOT NULL,
    used_at          TIMESTAMPTZ,
    CHECK ((platform_admin AND org_id IS NULL) OR (NOT platform_admin AND org_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS email_login_tokens_recent_idx ON email_login_tokens (email, created_at DESC);

CREATE TABLE IF NOT EXISTS platform_sessions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash  TEXT NOT NULL UNIQUE,
    email       TEXT NOT NULL CHECK (email = lower(email)),
    expires_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS platform_sessions_expiry_idx ON platform_sessions (expires_at);

CREATE TABLE IF NOT EXISTS platform_audit_log (
    id          BIGSERIAL PRIMARY KEY,
    actor_email TEXT NOT NULL,
    action      TEXT NOT NULL,
    target      TEXT,
    details     JSONB NOT NULL DEFAULT '{}',
    at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_audit_at_idx ON platform_audit_log (at DESC);
