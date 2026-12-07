"""Deals endpoints."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from .. import store
from ..auth import Principal
from ..config import Settings
from ..deps import database_url, require_workspace
from ..schemas import DealIn

router = APIRouter(prefix="/v1", tags=["deals"])


@router.get("/deals")
def list_deals(principal: Principal = Depends(require_workspace)) -> list[dict]:
    """List deals for the caller's organization."""
    with store.connect(database_url(Settings.from_env())) as conn:
        return store.list_deals(conn, principal.org_id)


@router.post("/deals", status_code=201)
def create_deal(body: DealIn, principal: Principal = Depends(require_workspace)) -> dict:
    """Create a manual deal in the caller's organization."""
    with store.connect(database_url(Settings.from_env())) as conn:
        return store.create_deal(conn, principal.org_id, body.name, body.stage or None, body.amount, principal.actor)


@router.get("/deals/{deal_id}")
def get_deal(deal_id: UUID, principal: Principal = Depends(require_workspace)) -> dict:
    """Return one deal with its risk warnings and linked calls."""
    with store.connect(database_url(Settings.from_env())) as conn:
        deal = store.get_deal(conn, principal.org_id, deal_id)
    if deal is None:
        raise HTTPException(status_code=404, detail="Deal not found")
    return deal
