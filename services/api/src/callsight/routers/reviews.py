"""Workspace review queue and follow-up ownership."""

from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from .. import store
from ..auth import Principal
from ..config import Settings
from ..deps import database_url, require_workspace

router = APIRouter(prefix="/v1", tags=["reviews"])


class ReviewUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assignee: str | None = Field(None, min_length=1, max_length=320)
    due_on: date | None = None
    reviewed: bool = False


@router.get("/reviews")
def inbox(
    view: Literal["open", "mine", "reviewed"] = "open",
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0),
    principal: Principal = Depends(require_workspace),
) -> dict:
    with store.connect(database_url(Settings.from_env())) as conn:
        calls = store.list_reviews(conn, principal.org_id, principal.subject, view, limit + 1, offset)
        assignees = store.review_assignees(conn, principal.org_id, principal.subject)
    return {"calls": calls[:limit], "assignees": assignees, "has_more": len(calls) > limit}


@router.patch("/calls/{call_id}/review")
def update_review(call_id: UUID, body: ReviewUpdate, principal: Principal = Depends(require_workspace)) -> dict:
    fields = body.model_fields_set
    if not fields:
        raise HTTPException(status_code=422, detail="Provide at least one review field")
    with store.connect(database_url(Settings.from_env())) as conn:
        if body.assignee and body.assignee not in store.review_assignees(conn, principal.org_id, principal.subject):
            raise HTTPException(status_code=422, detail="Choose a reviewer from this workspace")
        review = store.update_review(
            conn, principal.org_id, call_id, principal.actor, body.model_dump(exclude_unset=True)
        )
        if review is None:
            raise HTTPException(status_code=404, detail="Finished call not found")
        store.audit(
            conn, principal.org_id, principal.actor, "call.review", str(call_id),
            body.model_dump(exclude_unset=True, mode="json"),
        )
    return review
