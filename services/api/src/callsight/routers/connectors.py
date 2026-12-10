"""Inbound webhooks and external connector setup (Zoom, Google Meet, HubSpot)."""

from __future__ import annotations

from urllib.parse import quote
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse, Response

from .. import auth, hubspot, meet, remote, store
from ..auth import Principal
from ..config import Settings
from ..connectors import Unauthorized
from ..deps import database_url, hubspot_token, require_admin, require_workspace
from ..registry import available, create, load_builtins
from ..schemas import ConnectorSecret
from ..service import analyze_text_with_transcript

router = APIRouter(prefix="/v1", tags=["connectors"])


@router.post("/orgs/{org_id}/connectors/{name}/webhook")
async def connector_webhook(org_id: UUID, name: str, request: Request) -> dict:
    """Inbound calls from other systems, signed with the org's webhook secret
    (`python -m callsight.admin webhook-secret`). Transcripts are analyzed now; recording URLs are queued."""
    settings = Settings.from_env()
    db_url = database_url(settings)
    load_builtins()
    if name not in available("connector"):
        raise HTTPException(status_code=404, detail=f"Unknown connector '{name}'")
    with store.connect(db_url) as conn:
        secret = store.connector_secret(conn, org_id, name)
        competitors = store.org_competitors(conn, org_id)
        settings = auth.settings_for_org(conn, org_id, settings)
    if secret is None:
        raise HTTPException(status_code=404, detail=f"Unknown organization, or the {name} connector is not set up")
    body = await request.body()
    try:
        inbound = create("connector", name, secret=secret).parse(body, request.headers)
    except Unauthorized as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except ValueError as exc:
        with store.connect(db_url) as conn:
            store.record_connector_import_rejection(conn, org_id, name, "invalid_payload")
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if inbound.reply is not None:
        return inbound.reply

    actor = f"webhook:{name}"
    if inbound.recording_url is not None:
        try:
            remote.check_url(inbound.recording_url)  # reject internal URLs now; the worker checks again
        except remote.UnsafeURL as exc:
            with store.connect(db_url) as conn:
                store.record_connector_import_rejection(conn, org_id, name, "unsafe_recording_url")
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        new_id = uuid4()
        with store.connect(db_url) as conn:
            store.create_queued_call(
                conn, org_id, new_id, inbound.external_id, recording_url=inbound.recording_url, source=name
            )
            store.audit(conn, org_id, actor, "call.create", str(new_id), {"source": name, "via": "recording_url"})
        return {"id": new_id, "status": "queued"}
    try:
        transcript, report = analyze_text_with_transcript(
            inbound.transcript, call_id=inbound.external_id, settings=settings, extra_competitors=competitors
        )
    except ValueError as exc:
        with store.connect(db_url) as conn:
            store.record_connector_import_rejection(conn, org_id, name, "invalid_transcript")
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    with store.connect(db_url) as conn:
        call_id = store.save_call(conn, org_id, transcript, report, source=name)
        store.audit(conn, org_id, actor, "call.create", str(call_id), {"source": name, "via": "transcript"})
    return {"id": call_id, "status": "done"}


@router.get("/connectors")
def connectors_status(principal: Principal = Depends(require_workspace)) -> dict:
    """Configuration status for Zoom, Google Meet, and HubSpot."""
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        configured = store.configured_connectors(conn, principal.org_id)
        google = store.google_connections(conn, principal.org_id)
    return {
        "zoom": {
            "configured": "zoom" in configured,
            "webhook_url": f"{settings.public_url}/v1/orgs/{principal.org_id}/connectors/zoom/webhook",
        },
        "google_meet": {
            "configured": meet.configured(settings),
            "redirect_uri": meet.redirect_uri(settings),
            "connections": google,
        },
        "hubspot": {"configured": "hubspot" in configured},
    }


@router.put("/connectors/zoom", status_code=204)
def set_zoom_secret(body: ConnectorSecret, principal: Principal = Depends(require_admin)) -> Response:
    """The Secret Token from the Zoom app's Feature page; Zoom signs its webhooks with it."""
    with store.connect(database_url(Settings.from_env())) as conn:
        store.set_connector_secret(conn, principal.org_id, "zoom", body.secret.strip() or None, principal.actor)
    return Response(status_code=204)


@router.put("/connectors/hubspot", status_code=204)
def set_hubspot_token(body: ConnectorSecret, principal: Principal = Depends(require_admin)) -> Response:
    """A HubSpot private-app access token (checked with HubSpot, stored encrypted); empty removes it."""
    settings = Settings.from_env()
    token = body.secret.strip()
    if token:
        if not settings.secret_key:
            raise HTTPException(
                status_code=400, detail="Set CALLSIGHT_SECRET_KEY on the server first; it encrypts the token"
            )
        try:
            hubspot.check(token)
        except (hubspot.HubSpotError, httpx.HTTPError) as exc:
            raise HTTPException(status_code=400, detail=str(exc) or "Could not reach HubSpot") from exc
    with store.connect(database_url(settings)) as conn:
        stored = auth.cipher(settings).encrypt(token.encode()).decode() if token else None
        store.set_connector_secret(conn, principal.org_id, "hubspot", stored, principal.actor)
    return Response(status_code=204)


@router.post("/connectors/hubspot/sync")
def sync_hubspot(principal: Principal = Depends(require_admin)) -> dict:
    """Import or update every HubSpot deal now. Returns {"created": n, "updated": m}."""
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        token = hubspot_token(conn, settings, principal.org_id)
    if token is None:
        raise HTTPException(status_code=400, detail="HubSpot is not connected (or its token must be entered again)")
    try:
        deals = list(hubspot.deals(token))
    except (hubspot.HubSpotError, httpx.HTTPError) as exc:
        raise HTTPException(status_code=502, detail=str(exc) or "Could not reach HubSpot") from exc
    with store.connect(database_url(settings)) as conn:
        return store.upsert_crm_deals(conn, principal.org_id, "hubspot", deals, principal.actor)


@router.post("/connectors/google/connect")
def google_connect(principal: Principal = Depends(require_workspace)) -> dict:
    """Where to send the browser to connect the caller's Google account (the UI navigates there)."""
    settings = Settings.from_env()
    if not meet.configured(settings):
        raise HTTPException(status_code=404, detail="Google Meet is not configured on this server")
    return {"url": meet.authorize_url(settings, principal.org_id, principal.actor)}


@router.get("/connectors/google/callback", include_in_schema=False)
def google_callback(state: str = "", code: str = "", error: str = "") -> RedirectResponse:
    """Google sends the browser back here. No session is needed: the signed `state` says who asked."""
    settings = Settings.from_env()
    if not meet.configured(settings):
        raise HTTPException(status_code=404, detail="Google Meet is not configured on this server")
    if error or not code:
        return RedirectResponse(f"/#/settings?meet={quote('Google connection was cancelled.')}", status_code=303)
    try:
        meet.finish_connect(settings, code, state)
    except ValueError as exc:
        return RedirectResponse(f"/#/settings?meet={quote(str(exc))}", status_code=303)
    return RedirectResponse("/#/settings?meet=connected", status_code=303)


@router.delete("/connectors/google/{connection_id}", status_code=204)
def google_disconnect(connection_id: UUID, principal: Principal = Depends(require_workspace)) -> Response:
    """Disconnect a Google Meet account and revoke its refresh token."""
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        row = store.delete_google_connection(conn, principal.org_id, connection_id, principal.actor)
    if row is None:
        raise HTTPException(status_code=404, detail="No such connection")
    meet.revoke(settings, row["refresh_token"])
    return Response(status_code=204)
