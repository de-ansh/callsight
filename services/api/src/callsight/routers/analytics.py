"""Semantic search, trends, and audit log endpoints."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import store
from ..auth import Principal
from ..config import Settings
from ..deps import database_url, require_admin, require_read

router = APIRouter(prefix="/v1", tags=["analytics"])
log = logging.getLogger("callsight.api")


@router.get("/search")
def search(
    q: str = Query(..., min_length=1, max_length=200, description="What to look for, in plain words"),
    limit: int = Query(20, ge=1, le=100),
    principal: Principal = Depends(require_read),
) -> dict:
    """Transcript lines across this organization's calls closest in meaning to `q`, best first."""
    from .. import api as _api

    settings = Settings.from_env()
    if not settings.embed_model:
        raise HTTPException(status_code=503, detail="Semantic search is off: set CALLSIGHT_EMBED_MODEL")
    try:
        vector = _api.ollama_embed(settings.ollama_url, settings.embed_model, [q.strip()], timeout=30)[0]
    except (OSError, ValueError, KeyError) as exc:  # urllib errors are OSErrors
        log.warning("search embedding failed: %s", exc)
        raise HTTPException(status_code=502, detail="The embedding server didn't answer; try again shortly") from exc
    with store.connect(database_url(settings)) as conn:
        return store.semantic_search(conn, principal.org_id, settings.embed_model, vector, limit)


@router.get("/trends")
def get_trends(days: int = Query(30, ge=1, le=365), principal: Principal = Depends(require_read)) -> dict:
    """Patterns across this organization's finished calls in the last `days` days."""
    with store.connect(database_url(Settings.from_env())) as conn:
        return store.trends(conn, principal.org_id, days)


@router.get("/audit")
def audit_log(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    principal: Principal = Depends(require_admin),
) -> list[dict]:
    """Who created or read what in this organization, newest first."""
    with store.connect(database_url(Settings.from_env())) as conn:
        return store.list_audit(conn, principal.org_id, limit, offset)
