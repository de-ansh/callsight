"""Pydantic request and response schemas for the HTTP API."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

SpeakerName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Phrase = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class AnalyzeRequest(BaseModel):
    call_id: str = "adhoc"
    transcript: str = Field(description="Plain text, one turn per line: '[mm:ss] Speaker: text'")
    competitors: list[str] = Field(default_factory=list)


class ConnectorSecret(BaseModel):
    secret: str = Field(default="", max_length=200)  # empty removes it


class DealIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    stage: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] | None = None
    amount: float | None = Field(default=None, ge=0)


class CallDeal(BaseModel):
    deal_id: UUID | None = None  # None unlinks


class CommentIn(BaseModel):
    segment_id: int = Field(ge=0, description="The transcript line (segment id) the comment is on")
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class SpeakerUpdate(BaseModel):
    names: dict[str, SpeakerName] = Field(
        default_factory=dict,
        max_length=20,
        description='Renames, e.g. {"Speaker 1": "Alex"}',
    )
    rep: SpeakerName | None = Field(None, description="Which speaker (after renaming) is the sales rep")


class Tracker(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    phrases: list[Phrase] = Field(min_length=1, max_length=20)


class OrgSettings(BaseModel):
    competitors: list[Phrase] | None = Field(
        default=None, max_length=50, description="Competitor names to flag when mentioned on a call"
    )
    trackers: list[Tracker] | None = Field(
        default=None, max_length=20, description="Named phrase lists matched on every call, past ones included"
    )


class KeyCreate(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    admin: bool = False


class AdminGrant(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=254)]


class GeminiSettingsIn(BaseModel):
    api_key: str | None = Field(default=None, max_length=256)
    model: str | None = Field(default=None, max_length=80)


class GeminiSettingsOut(BaseModel):
    configured: bool
    env_configured: bool
    model: str
    default_model: str
