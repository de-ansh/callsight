"""HubSpot CRM: import deals, and log each linked call as a note on its deal.

An admin pastes a private-app access token (scopes `crm.objects.deals.read` and
`crm.objects.deals.write`, the latter for notes). It is stored encrypted with CALLSIGHT_SECRET_KEY.
Built from HubSpot's CRM v3 API documentation; not yet run against a live account.
"""

from __future__ import annotations

import html
from datetime import datetime, timezone
from typing import Any, Iterator

import httpx

API = "https://api.hubapi.com"
TIMEOUT_S = 30
NOTE_TO_DEAL = 214  # HubSpot-defined association type: note -> deal


class HubSpotError(Exception):
    pass


def _call(method: str, token: str, path: str, **kw: Any) -> dict[str, Any]:
    res = httpx.request(method, f"{API}{path}", headers={"authorization": f"Bearer {token}"}, timeout=TIMEOUT_S, **kw)
    if res.status_code in (401, 403):
        raise HubSpotError(f"HubSpot refused the token (HTTP {res.status_code}). Check it and its scopes.")
    if res.status_code >= 400:
        raise HubSpotError(f"HubSpot error (HTTP {res.status_code}).")
    return res.json()


def check(token: str) -> None:
    """Raises HubSpotError unless the token can read deals."""
    _call("GET", token, "/crm/v3/objects/deals", params={"limit": 1})


def deals(token: str) -> Iterator[dict[str, Any]]:
    """Every deal: {crm_ref, name, stage, amount}. `stage` is HubSpot's stage id (e.g. "appointmentscheduled")."""
    # shortcut: stage ids, not their pipeline labels; fetch /crm/v3/pipelines/deals if people ask.
    params: dict[str, Any] = {"limit": 100, "properties": "dealname,dealstage,amount", "archived": "false"}
    while True:
        body = _call("GET", token, "/crm/v3/objects/deals", params=params)
        for d in body.get("results") or []:
            p = d.get("properties") or {}
            try:
                amount = float(p["amount"]) if p.get("amount") else None
            except ValueError:
                amount = None
            yield {"crm_ref": str(d["id"]), "name": (p.get("dealname") or f"Deal {d['id']}")[:200],
                   "stage": p.get("dealstage"), "amount": amount}
        after = ((body.get("paging") or {}).get("next") or {}).get("after")
        if not after:
            return
        params["after"] = after


def add_note(token: str, deal_ref: str, text: str, when: datetime | None = None) -> str:
    """Log `text` as a note on the deal; returns the note's id."""
    when = when or datetime.now(timezone.utc)
    body = _call("POST", token, "/crm/v3/objects/notes", json={
        "properties": {"hs_timestamp": when.isoformat(), "hs_note_body": html.escape(text).replace("\n", "<br>")},
        "associations": [{"to": {"id": deal_ref},
                          "types": [{"associationCategory": "HUBSPOT_DEFINED", "associationTypeId": NOTE_TO_DEAL}]}],
    })
    return str(body["id"])
