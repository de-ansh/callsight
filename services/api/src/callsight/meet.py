"""Google Meet connector: people connect their Google account; the worker imports Meet's transcripts.

Meet has no webhook for finished recordings that a self-hosted app can use without Cloud Pub/Sub, so
the worker polls: every few minutes it lists each connected person's meetings that ended in the last
day and imports any transcript it hasn't seen (calls.source_ref = the conference record). Meet's
transcript already names every speaker, so no audio is fetched. Needs a Workspace plan with Meet
transcripts, and an OAuth client the organization creates (CALLSIGHT_GOOGLE_CLIENT_ID/SECRET).
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Iterator
from urllib.parse import urlencode
from uuid import UUID

import httpx
from cryptography.fernet import InvalidToken
from itsdangerous import BadSignature, URLSafeTimedSerializer

from . import auth, store
from .config import Settings
from .service import analyze_text_with_transcript

log = logging.getLogger("callsight.meet")
SCOPE = "https://www.googleapis.com/auth/meetings.space.readonly"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
API = "https://meet.googleapis.com/v2"
SOURCE = "google_meet"
LOOKBACK = timedelta(hours=24)  # transcripts appear some minutes after a meeting ends
STATE_MAX_AGE_S = 600
TIMEOUT_S = 30


class Revoked(Exception):
    """Google refused the stored refresh token: the person must connect again."""


def configured(settings: Settings) -> bool:
    # The secret key encrypts stored tokens; without it they could not be read after a restart.
    return bool(settings.google_client_id and settings.google_client_secret and settings.secret_key)


def redirect_uri(settings: Settings) -> str:
    return f"{settings.public_url}/v1/connectors/google/callback"


def _states(settings: Settings) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.secret_key, salt="callsight-google-connect")


def authorize_url(settings: Settings, org_id: UUID, actor: str) -> str:
    """Google's consent page; `state` carries who asked, signed, so the callback needs no session."""
    state = _states(settings).dumps({"org": str(org_id), "actor": actor})
    return AUTH_URL + "?" + urlencode({
        "client_id": settings.google_client_id, "redirect_uri": redirect_uri(settings), "response_type": "code",
        "scope": SCOPE, "access_type": "offline", "prompt": "consent", "state": state,
    })


def finish_connect(settings: Settings, code: str, state: str) -> tuple[UUID, str]:
    """Exchange the code from Google's redirect for a refresh token and store it. Returns (org, actor)."""
    try:
        who = _states(settings).loads(state, max_age=STATE_MAX_AGE_S)
    except BadSignature as exc:
        raise ValueError("The connect link expired or was tampered with. Try again.") from exc
    res = httpx.post(TOKEN_URL, timeout=TIMEOUT_S, data={
        "code": code, "client_id": settings.google_client_id, "client_secret": settings.google_client_secret,
        "redirect_uri": redirect_uri(settings), "grant_type": "authorization_code",
    })
    if res.status_code != 200:
        raise ValueError(f"Google refused the sign-in (HTTP {res.status_code}).")
    token = res.json()
    if SCOPE not in token.get("scope", "").split() or not token.get("refresh_token"):
        raise ValueError("Google did not grant read access to Meet. Allow it on the consent screen.")
    org_id = UUID(who["org"])
    with store.connect(settings.database_url) as conn:
        store.save_google_connection(conn, org_id, who["actor"], auth.cipher(settings).encrypt(token["refresh_token"].encode()).decode())
    return org_id, who["actor"]


def revoke(settings: Settings, encrypted_token: str) -> None:
    """Best effort: tell Google to drop the grant. The stored copy is deleted either way."""
    try:
        token = auth.cipher(settings).decrypt(encrypted_token.encode()).decode()
        httpx.post(REVOKE_URL, data={"token": token}, timeout=TIMEOUT_S)
    except (InvalidToken, httpx.HTTPError):
        log.warning("could not revoke a Google token; it was deleted here anyway")


# --- polling ----------------------------------------------------------------------------------


def _access_token(settings: Settings, encrypted_token: str) -> str:
    try:
        refresh = auth.cipher(settings).decrypt(encrypted_token.encode()).decode()
    except InvalidToken as exc:
        raise Revoked("stored token can't be read (was CALLSIGHT_SECRET_KEY changed?); connect again") from exc
    res = httpx.post(TOKEN_URL, timeout=TIMEOUT_S, data={
        "client_id": settings.google_client_id, "client_secret": settings.google_client_secret,
        "refresh_token": refresh, "grant_type": "refresh_token",
    })
    if res.status_code in (400, 401) and "invalid_grant" in res.text:
        raise Revoked("Google access was removed or expired; connect again")
    res.raise_for_status()
    return res.json()["access_token"]


def _pages(token: str, path: str, key: str, params: dict[str, str] | None = None) -> Iterator[dict[str, Any]]:
    """Every item of a paginated Meet API list."""
    params = {**(params or {}), "pageSize": "100"}
    while True:
        res = httpx.get(f"{API}/{path}", params=params, headers={"authorization": f"Bearer {token}"}, timeout=TIMEOUT_S)
        res.raise_for_status()
        body = res.json()
        yield from body.get(key) or []
        if not body.get("nextPageToken"):
            return
        params["pageToken"] = body["nextPageToken"]


def _time(value: str) -> datetime:
    """RFC 3339 as Google writes it (Z suffix, up to 9 fractional digits), on Python 3.10 too."""
    value = re.sub(r"(\.\d{6})\d+", r"\1", value.replace("Z", "+00:00"))
    return datetime.fromisoformat(value)


def _speaker(participant: dict[str, Any]) -> str:
    for kind in ("signedinUser", "anonymousUser", "phoneUser"):
        name = (participant.get(kind) or {}).get("displayName")
        if name:
            return re.sub(r"[:\[\]\s]+", " ", name).strip()[:40] or "Speaker"
    return "Speaker"


def transcript_text(record: dict[str, Any], participants: list[dict[str, Any]], entries: list[dict[str, Any]]) -> str:
    """Meet transcript entries in the `[h:mm:ss] Speaker: text` format, timed from the meeting start."""
    names = {p["name"]: _speaker(p) for p in participants if p.get("name")}
    start = _time(record["startTime"])
    lines = []
    for e in entries:
        text = " ".join(str(e.get("text") or "").split())
        if not text or not e.get("startTime"):
            continue
        offset = max(0, int((_time(e["startTime"]) - start).total_seconds()))
        h, rem = divmod(offset, 3600)
        lines.append(f"[{h}:{rem // 60:02d}:{rem % 60:02d}] {names.get(e.get('participant'), 'Speaker')}: {text}")
    return "\n".join(lines)


def _sync_connection(settings: Settings, conn_row: dict[str, Any], now: datetime) -> int:
    token = _access_token(settings, conn_row["refresh_token"])
    org_id = conn_row["org_id"]
    since = (now - LOOKBACK).strftime("%Y-%m-%dT%H:%M:%SZ")
    imported = 0
    for record in _pages(token, "conferenceRecords", "conferenceRecords", {"filter": f'end_time>="{since}"'}):
        ref = record["name"]
        with store.connect(settings.database_url) as conn:
            if store.has_source_ref(conn, org_id, SOURCE, ref):
                continue
        transcripts = [t for t in _pages(token, f"{ref}/transcripts", "transcripts") if t.get("state") == "FILE_GENERATED"]
        if not transcripts:
            continue  # none, or not ready yet: the next poll looks again
        participants = list(_pages(token, f"{ref}/participants", "participants"))
        entries = [e for t in transcripts for e in _pages(token, f"{t['name']}/entries", "transcriptEntries")]
        text = transcript_text(record, participants, entries)
        if not text:
            continue
        name = f"Google Meet {_time(record['startTime']):%Y-%m-%d %H:%M} UTC"
        with store.connect(settings.database_url) as conn:
            competitors = store.org_competitors(conn, org_id)
            call_settings = auth.settings_for_org(conn, org_id, settings)
        transcript, report = analyze_text_with_transcript(text, call_id=name, settings=call_settings,
                                                          extra_competitors=competitors)
        with store.connect(settings.database_url) as conn:
            if store.has_source_ref(conn, org_id, SOURCE, ref):  # another worker or person got there first
                continue
            call_id = store.save_call(conn, org_id, transcript, report, source=SOURCE, source_ref=ref)
            store.audit(conn, org_id, f"connector:{SOURCE}", "call.create", str(call_id),
                        {"source": SOURCE, "connected_by": conn_row["actor"]})
        imported += 1
    return imported


def sync_all(settings: Settings, now: datetime | None = None) -> int:
    """Import new transcripts for every connected account. One failing account doesn't stop the rest."""
    now = now or datetime.now(timezone.utc)
    with store.connect(settings.database_url) as conn:
        rows = store.google_connections(conn)
    total = 0
    for row in rows:
        error = None
        try:
            total += _sync_connection(settings, row, now)
        except Revoked as exc:
            error = str(exc)
        except Exception as exc:  # Google down, quota, a malformed record: record it and move on
            log.exception("Meet sync failed for %s", row["actor"])
            error = f"{type(exc).__name__}: {exc}"[:500]
        with store.connect(settings.database_url) as conn:
            store.mark_google_sync(conn, row["id"], error)
    if total:
        log.info("imported %d Google Meet call(s)", total)
    return total
