"""Health and current-user identity endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from .. import __version__, auth, store
from ..auth import Principal
from ..config import Settings
from ..deps import require_key

router = APIRouter()


@router.get("/auth/me")
def whoami(principal: Principal = Depends(require_key)) -> dict:
    """Who this request is authenticated as: 'user:<email>' for sign-in, 'key:<name>' for API keys."""
    settings = Settings.from_env()
    org_gemini_key = None
    if settings.database_url and settings.secret_key and principal.org_id is not None:
        with store.connect(settings.database_url) as conn:
            org_gemini_key = auth.decrypt_org_gemini_key(conn, settings, principal.org_id)
    return {
        "actor": principal.actor,
        "org_id": principal.org_id,
        "admin": principal.admin,
        "semantic_search": auth.embedding_for_org(settings, org_gemini_key) is not None,
        **({"subject": principal.subject, "key_purpose": principal.purpose} if principal.key_id else {}),
    }


@router.get("/health")
def health() -> dict[str, str]:
    """Service liveness and version."""
    return {"status": "ok", "version": __version__}
