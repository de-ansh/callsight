"""Health and current-user identity endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from .. import __version__
from ..auth import Principal
from ..config import Settings
from ..deps import require_key

router = APIRouter()


@router.get("/auth/me")
def whoami(principal: Principal = Depends(require_key)) -> dict:
    """Who this request is authenticated as: 'user:<email>' for sign-in, 'key:<name>' for API keys."""
    return {
        "actor": principal.actor,
        "org_id": principal.org_id,
        "admin": principal.admin,
        "semantic_search": bool(Settings.from_env().embed_model),
        **({"subject": principal.subject, "key_purpose": principal.purpose} if principal.key_id else {}),
    }


@router.get("/health")
def health() -> dict[str, str]:
    """Service liveness and version."""
    return {"status": "ok", "version": __version__}
