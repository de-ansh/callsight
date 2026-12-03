import hashlib
import hmac
import json
import os
import time
import uuid
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit

import pytest

pytest.importorskip("httpx")
import httpx  # noqa: E402

from callsight import meet  # noqa: E402
from callsight.config import Settings  # noqa: E402

DB_URL = os.environ.get("CALLSIGHT_TEST_DATABASE_URL")
SETTINGS = Settings(google_client_id="cid", google_client_secret="csecret", secret_key="k" * 32,
                    public_url="https://callsight.example.com", database_url=DB_URL or "")
RECORD = {"name": "conferenceRecords/rec1", "startTime": "2026-11-30T10:00:00.123456789Z",
          "endTime": "2026-11-30T10:30:00Z"}
PARTICIPANTS = [
    {"name": "conferenceRecords/rec1/participants/a", "signedinUser": {"user": "users/1", "displayName": "Alex Rep"}},
    {"name": "conferenceRecords/rec1/participants/b", "anonymousUser": {"displayName": "Priya [Acme]: CTO"}},
]
ENTRIES = [
    {"participant": "conferenceRecords/rec1/participants/a", "text": "Thanks for joining.",
     "startTime": "2026-11-30T10:00:05Z"},
    {"participant": "conferenceRecords/rec1/participants/b", "text": "Honestly the price\nis too expensive.",
     "startTime": "2026-11-30T11:02:03.5Z"},
    {"participant": "conferenceRecords/rec1/participants/zz", "text": "", "startTime": "2026-11-30T11:03:00Z"},
]


def test_transcript_text_names_speakers_and_times_from_the_start():
    text = meet.transcript_text(RECORD, PARTICIPANTS, ENTRIES)
    assert text == ("[0:00:04] Alex Rep: Thanks for joining.\n"
                    "[1:02:03] Priya Acme CTO: Honestly the price is too expensive.")
    from callsight.providers.text_asr import TextTranscriptParser

    assert [s.speaker for s in TextTranscriptParser().transcribe(text, "t").segments] == ["Alex Rep", "Priya Acme CTO"]


def test_configured_needs_the_secret_key():
    assert meet.configured(SETTINGS)
    assert not meet.configured(Settings(google_client_id="cid", google_client_secret="s"))


def test_connect_state_is_signed():
    url = meet.authorize_url(SETTINGS, uuid.uuid4(), "user:a@x.com")
    q = parse_qs(urlsplit(url).query)
    assert q["redirect_uri"] == ["https://callsight.example.com/v1/connectors/google/callback"]
    assert q["scope"] == [meet.SCOPE] and q["access_type"] == ["offline"]
    with pytest.raises(ValueError, match="expired or was tampered"):
        meet.finish_connect(SETTINGS, "code", q["state"][0] + "x")


def test_connect_refuses_a_grant_without_meet_access(monkeypatch):
    state = parse_qs(urlsplit(meet.authorize_url(SETTINGS, uuid.uuid4(), "key:a")).query)["state"][0]
    monkeypatch.setattr(httpx, "post", lambda url, **kw: httpx.Response(
        200, json={"refresh_token": "r", "scope": "openid email"}))
    with pytest.raises(ValueError, match="did not grant"):
        meet.finish_connect(SETTINGS, "code", state)


class FakeGoogle:
    """Answers the token, revoke and Meet API calls the connector makes."""

    def __init__(self):
        self.revoked_grant = False
        self.transcript_state = "FILE_GENERATED"
        self.calls = []

    def post(self, url, data=None, **kw):
        self.calls.append(url)
        res = self._post(url, data)
        res.request = httpx.Request("POST", url)
        return res

    def _post(self, url, data):
        if url == meet.TOKEN_URL and data.get("grant_type") == "authorization_code":
            return httpx.Response(200, json={"refresh_token": "refresh-1", "access_token": "a", "scope": meet.SCOPE})
        if url == meet.TOKEN_URL:
            if self.revoked_grant:
                return httpx.Response(400, json={"error": "invalid_grant"})
            assert data["refresh_token"] == "refresh-1"
            return httpx.Response(200, json={"access_token": "access-1"})
        return httpx.Response(200, json={})

    def get(self, url, params=None, headers=None, **kw):
        assert headers["authorization"] == "Bearer access-1"
        path = url.removeprefix(meet.API + "/")
        bodies = {
            "conferenceRecords": {"conferenceRecords": [RECORD]},
            "conferenceRecords/rec1/transcripts": {"transcripts": [
                {"name": "conferenceRecords/rec1/transcripts/t1", "state": self.transcript_state}]},
            "conferenceRecords/rec1/participants": {"participants": PARTICIPANTS},
        }
        if path == "conferenceRecords/rec1/transcripts/t1/entries":  # two pages
            first = not (params or {}).get("pageToken")
            return httpx.Response(200, json={"transcriptEntries": ENTRIES[:1] if first else ENTRIES[1:],
                                             **({"nextPageToken": "p2"} if first else {})}, request=httpx.Request("GET", url))
        if path == "conferenceRecords":
            assert params["filter"].startswith('end_time>="2026-11-29T')
        return httpx.Response(200, json=bodies[path], request=httpx.Request("GET", url))


needs_db = pytest.mark.skipif(not DB_URL, reason="needs test Postgres")


@needs_db
def test_connect_poll_import_once_and_disconnect(monkeypatch):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from callsight import auth, store
    from callsight.api import app

    google = FakeGoogle()
    monkeypatch.setattr(httpx, "post", google.post)
    monkeypatch.setattr(httpx, "get", google.get)
    for name, value in (("DATABASE_URL", DB_URL), ("GOOGLE_CLIENT_ID", "cid"), ("GOOGLE_CLIENT_SECRET", "csecret"),
                        ("SECRET_KEY", "k" * 32), ("PUBLIC_URL", "https://callsight.example.com")):
        monkeypatch.setenv(f"CALLSIGHT_{name}", value)
    org_name = f"pytest-meet-{uuid.uuid4().hex[:8]}"
    with store.connect(DB_URL) as conn:
        key = auth.create_key(conn, org_name, "rep")
    c = TestClient(app, headers={"authorization": f"Bearer {key}"})

    url = c.post("/v1/connectors/google/connect").json()["url"]
    state = parse_qs(urlsplit(url).query)["state"][0]
    res = c.get("/v1/connectors/google/callback", params={"code": "c", "state": state}, follow_redirects=False)
    assert res.status_code == 303 and res.headers["location"] == "/#/settings?meet=connected"
    status = c.get("/v1/connectors").json()["google_meet"]
    assert status["configured"] and [x["actor"] for x in status["connections"]] == ["key:rep"]
    assert "refresh_token" not in status["connections"][0]
    with store.connect(DB_URL) as conn:
        stored = conn.execute("SELECT refresh_token FROM google_connections c JOIN orgs o ON o.id = c.org_id"
                              " WHERE o.name = %s", (org_name,)).fetchone()["refresh_token"]
    assert "refresh-1" not in stored  # encrypted at rest

    now = datetime(2026, 11, 30, 12, 0, tzinfo=timezone.utc)
    settings = Settings.from_env()
    # sync_all covers every org in the shared test DB, so count this org's calls instead of its return value.
    google.transcript_state = "STARTED"  # not ready: nothing imported yet
    meet.sync_all(settings, now)
    assert c.get("/v1/calls").json() == []
    google.transcript_state = "FILE_GENERATED"
    meet.sync_all(settings, now)
    meet.sync_all(settings, now)  # seen already: not imported again
    calls = c.get("/v1/calls").json()
    assert [x["external_id"] for x in calls] == ["Google Meet 2026-11-30 10:00 UTC"]
    call = c.get(f"/v1/calls/{calls[0]['id']}").json()
    assert call["source"] == "google_meet" and call["speakers"] == ["Alex Rep", "Priya Acme CTO"]
    assert "pricing_objection" in {i["kind"] for i in call["insights"]}

    google.revoked_grant = True
    meet.sync_all(settings, now)
    conn_row = c.get("/v1/connectors").json()["google_meet"]["connections"][0]
    assert "connect again" in conn_row["last_error"]

    assert c.delete(f"/v1/connectors/google/{conn_row['id']}").status_code == 204
    assert meet.REVOKE_URL in google.calls
    assert c.get("/v1/connectors").json()["google_meet"]["connections"] == []
    assert c.delete(f"/v1/connectors/google/{conn_row['id']}").status_code == 404


@needs_db
def test_zoom_secret_is_admin_only_and_signs_the_webhook(monkeypatch):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from callsight import auth, store
    from callsight.api import app

    monkeypatch.setenv("CALLSIGHT_DATABASE_URL", DB_URL)
    org_name = f"pytest-zoom-{uuid.uuid4().hex[:8]}"
    with store.connect(DB_URL) as conn:
        member = auth.create_key(conn, org_name, "member")
        admin = auth.create_key(conn, org_name, "admin", admin=True)
    m = TestClient(app, headers={"authorization": f"Bearer {member}"})
    a = TestClient(app, headers={"authorization": f"Bearer {admin}"})
    assert m.put("/v1/connectors/zoom", json={"secret": "zs"}).status_code == 403
    assert a.put("/v1/connectors/zoom", json={"secret": "zs"}).status_code == 204
    status = m.get("/v1/connectors").json()["zoom"]
    assert status["configured"] and status["webhook_url"].endswith("/connectors/zoom/webhook")

    path = urlsplit(status["webhook_url"]).path
    body = json.dumps({"event": "endpoint.url_validation", "payload": {"plainToken": "tok"}}).encode()
    ts = str(int(time.time()))
    sig = "v0=" + hmac.new(b"zs", f"v0:{ts}:".encode() + body, hashlib.sha256).hexdigest()
    res = TestClient(app).post(path, content=body, headers={"x-zm-signature": sig, "x-zm-request-timestamp": ts})
    assert res.status_code == 200 and res.json()["encryptedToken"] == hmac.new(b"zs", b"tok", hashlib.sha256).hexdigest()

    assert a.put("/v1/connectors/zoom", json={"secret": ""}).status_code == 204
    res = TestClient(app).post(path, content=body, headers={"x-zm-signature": sig, "x-zm-request-timestamp": ts})
    assert res.status_code == 404  # turned off
