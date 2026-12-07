"""Shared FastAPI dependencies and request helpers."""

from __future__ import annotations

from uuid import UUID

from cryptography.fernet import InvalidToken
from fastapi import Depends, HTTPException, Request

from . import auth, sso, store
from .auth import Principal
from .config import Settings

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def database_url(settings: Settings) -> str:
    """Return configured Postgres URL or fail clearly with 503 when persistence is disabled."""
    if not settings.database_url:
        raise HTTPException(status_code=503, detail="Persistence is disabled: CALLSIGHT_DATABASE_URL is not set")
    return settings.database_url


def require_key(request: Request) -> Principal:
    """The organization behind the request's API key, or behind the signed-in user's session.
    401 without either."""
    header = request.headers.get("authorization", "")
    key = header[7:].strip() if header.lower().startswith("bearer ") else request.headers.get("x-api-key")
    if not key:
        principal = sso.session_principal(request)
        if principal is None:
            raise HTTPException(status_code=401, detail="Sign in or send an API key", headers={"WWW-Authenticate": "Bearer"})
        # Cookies ride along on cross-site requests; a custom header cannot be sent cross-site without
        # an explicit CORS allowlist, so requiring it blocks CSRF on session-authenticated writes.
        if request.method not in SAFE_METHODS and request.headers.get("x-callsight-csrf") != "1":
            raise HTTPException(status_code=403, detail="Missing X-Callsight-CSRF header")
        return principal
    with store.connect(database_url(Settings.from_env())) as conn:
        principal = auth.principal_for_key(conn, key)
    if principal is None:
        raise HTTPException(status_code=401, detail="Invalid or revoked API key", headers={"WWW-Authenticate": "Bearer"})
    return principal


def require_workspace(principal: Principal = Depends(require_key)) -> Principal:
    if principal.purpose != "workspace":
        raise HTTPException(status_code=403, detail="This API key has a limited purpose")
    return principal


def require_ingest(principal: Principal = Depends(require_key)) -> Principal:
    if principal.purpose not in ("workspace", "import"):
        raise HTTPException(status_code=403, detail="This API key cannot import calls")
    return principal


def require_read(principal: Principal = Depends(require_key)) -> Principal:
    if principal.purpose not in ("workspace", "read"):
        raise HTTPException(status_code=403, detail="This API key cannot read calls")
    return principal


def require_export(principal: Principal = Depends(require_key)) -> Principal:
    if not (principal.admin or principal.purpose == "export"):
        raise HTTPException(status_code=403, detail="Export requires an administrator or an export API key")
    return principal


def require_admin(principal: Principal = Depends(require_key)) -> Principal:
    """Like require_key, but 403 unless the key or signed-in person is an admin of the organization."""
    if not principal.admin:
        raise HTTPException(status_code=403, detail="Only an administrator can do this")
    return principal


def hubspot_token(conn, settings: Settings, org_id: UUID) -> str | None:
    """Decrypt the organization's stored HubSpot token, returning None if missing or rotated."""
    stored = store.connector_secret(conn, org_id, "hubspot")
    if not stored:
        return None
    try:
        return auth.cipher(settings).decrypt(stored.encode()).decode()
    except InvalidToken:
        return None  # CALLSIGHT_SECRET_KEY changed: an admin pastes the token again
