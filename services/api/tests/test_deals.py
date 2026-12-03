import os
import uuid

import pytest

pytest.importorskip("httpx")
import httpx  # noqa: E402

from callsight import hubspot  # noqa: E402

DB_URL = os.environ.get("CALLSIGHT_TEST_DATABASE_URL")
CALL = """[00:00] Alex: Thanks for joining, Priya.
[00:10] Priya: Honestly the price is too expensive for us. We also looked at Gong.
[00:30] Alex: Understood, thanks."""


class FakeHubSpot:
    """Answers the deals list (two pages) and note creation."""

    def __init__(self):
        self.notes = []
        self.token = "pat-good"

    def request(self, method, url, headers=None, params=None, json=None, **kw):
        req = httpx.Request(method, url)
        if headers["authorization"] != f"Bearer {self.token}":
            return httpx.Response(401, json={}, request=req)
        path = url.removeprefix(hubspot.API)
        if method == "GET" and path == "/crm/v3/objects/deals":
            if (params or {}).get("after"):
                return httpx.Response(200, json={"results": [
                    {"id": "202", "properties": {"dealname": "Globex", "dealstage": "closedwon", "amount": "oops"}}]}, request=req)
            return httpx.Response(200, json={"results": [
                {"id": "101", "properties": {"dealname": "Acme expansion", "dealstage": "appointmentscheduled", "amount": "12000"}}],
                "paging": {"next": {"after": "p2"}}}, request=req)
        if method == "POST" and path == "/crm/v3/objects/notes":
            self.notes.append(json)
            return httpx.Response(201, json={"id": f"note-{len(self.notes)}"}, request=req)
        raise AssertionError(f"unexpected {method} {url}")


def test_deals_are_paged_and_amounts_parsed(monkeypatch):
    fake = FakeHubSpot()
    monkeypatch.setattr(httpx, "request", fake.request)
    assert list(hubspot.deals("pat-good")) == [
        {"crm_ref": "101", "name": "Acme expansion", "stage": "appointmentscheduled", "amount": 12000.0},
        {"crm_ref": "202", "name": "Globex", "stage": "closedwon", "amount": None},
    ]
    with pytest.raises(hubspot.HubSpotError, match="refused the token"):
        hubspot.check("pat-bad")
    assert hubspot.add_note("pat-good", "101", "Line <1>\nLine 2") == "note-1"
    note = fake.notes[0]
    assert note["properties"]["hs_note_body"] == "Line &lt;1&gt;<br>Line 2"
    assert note["associations"][0]["to"] == {"id": "101"}


@pytest.mark.skipif(not DB_URL, reason="needs test Postgres")
def test_deals_hubspot_sync_link_and_note(monkeypatch):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from callsight import auth, store
    from callsight.api import app

    fake = FakeHubSpot()
    monkeypatch.setattr(httpx, "request", fake.request)
    monkeypatch.setenv("CALLSIGHT_DATABASE_URL", DB_URL)
    monkeypatch.setenv("CALLSIGHT_SECRET_KEY", "k" * 32)
    org = f"pytest-deal-{uuid.uuid4().hex[:8]}"
    with store.connect(DB_URL) as conn:
        member, admin = auth.create_key(conn, org, "rep"), auth.create_key(conn, org, "boss", admin=True)
    m = TestClient(app, headers={"authorization": f"Bearer {member}"})
    a = TestClient(app, headers={"authorization": f"Bearer {admin}"})

    # A manual deal, then a call linked to it: warnings come from the last call.
    manual = m.post("/v1/deals", json={"name": "  Initech pilot ", "amount": 5000}).json()
    assert manual["name"] == "Initech pilot" and manual["source"] == "manual"
    assert m.get(f"/v1/deals/{manual['id']}").json()["risks"] == ["No calls yet"]
    call_id = m.post("/v1/analyze", json={"transcript": CALL}).json()["id"]
    res = m.put(f"/v1/calls/{call_id}/deal", json={"deal_id": manual["id"]}).json()
    assert res["deal"]["name"] == "Initech pilot" and res["crm_note"] is None  # not a CRM deal
    deal = m.get(f"/v1/deals/{manual['id']}").json()
    assert deal["calls"] == 1 and [c["id"] for c in deal["call_list"]] == [call_id]
    assert "Pricing concern on the last call" in deal["risks"] and "Last call ended without a next step" in deal["risks"]
    assert m.get(f"/v1/calls/{call_id}").json()["deal"]["name"] == "Initech pilot"

    # HubSpot: admin-only token, checked, stored encrypted; sync is idempotent.
    assert m.put("/v1/connectors/hubspot", json={"secret": "pat-good"}).status_code == 403
    assert a.put("/v1/connectors/hubspot", json={"secret": "pat-bad"}).status_code == 400
    assert a.put("/v1/connectors/hubspot", json={"secret": "pat-good"}).status_code == 204
    with store.connect(DB_URL) as conn:
        assert "pat-good" not in str(conn.execute(
            "SELECT connector_secrets FROM orgs WHERE name = %s", (org,)).fetchone()["connector_secrets"])
    assert m.get("/v1/connectors").json()["hubspot"] == {"configured": True}
    assert a.post("/v1/connectors/hubspot/sync").json() == {"created": 2, "updated": 0}
    assert a.post("/v1/connectors/hubspot/sync").json() == {"created": 0, "updated": 2}
    deals = {d["name"]: d for d in m.get("/v1/deals").json()}
    assert set(deals) == {"Initech pilot", "Acme expansion", "Globex"}
    assert deals["Acme expansion"]["amount"] == 12000 and deals["Acme expansion"]["source"] == "hubspot"

    # Linking to a HubSpot deal logs the summary as a note; a failure leaves the link in place.
    res = m.put(f"/v1/calls/{call_id}/deal", json={"deal_id": deals["Acme expansion"]["id"]}).json()
    assert res["crm_note"] == "logged" and m.get(f"/v1/calls/{call_id}").json()["deal"]["crm_note_ref"] == "note-1"
    assert fake.notes[0]["associations"][0]["to"] == {"id": "101"}
    assert f"/#/calls/{call_id}" in fake.notes[0]["properties"]["hs_note_body"]
    fake.token = "pat-revoked"
    res = m.put(f"/v1/calls/{call_id}/deal", json={"deal_id": deals["Globex"]["id"]}).json()
    assert res["crm_note"].startswith("failed:") and res["deal"]["name"] == "Globex"

    assert m.put(f"/v1/calls/{call_id}/deal", json={"deal_id": None}).json()["deal"] is None
    assert m.get(f"/v1/calls/{call_id}").json()["deal"] is None
    assert m.put(f"/v1/calls/{call_id}/deal", json={"deal_id": str(uuid.uuid4())}).status_code == 404
    with store.connect(DB_URL) as conn:
        stranger = auth.create_key(conn, f"pytest-deal-{uuid.uuid4().hex[:8]}", "x")
    s = TestClient(app, headers={"authorization": f"Bearer {stranger}"})
    assert s.get(f"/v1/deals/{manual['id']}").status_code == 404 and s.get("/v1/deals").json() == []
