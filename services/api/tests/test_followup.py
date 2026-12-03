import os
import uuid

import pytest

from callsight import followup
from callsight.config import Settings

DB_URL = os.environ.get("CALLSIGHT_TEST_DATABASE_URL")
CALL = """[00:00] Alex: Thanks for joining, Priya.
[00:10] Priya: Honestly the price is too expensive for us this quarter.
[00:30] Alex: Understood. I'll send over the pricing breakdown today.
[00:50] Priya: OK. Let's schedule a demo next Tuesday with my team."""


def test_template_uses_concerns_promises_and_next_step():
    call = {"speakers": ["Alex", "Priya"], "rep_speaker": None, "stats": {"rep": "Alex"}, "insights": [
        {"kind": "pricing_objection", "title": "Pricing", "evidence": []},
        {"kind": "action_item", "title": "I'll send over the pricing breakdown today.", "evidence": []},
        {"kind": "next_step", "title": "Next step", "evidence": [{"quote": "Let's schedule a demo next Tuesday."}]},
    ]}
    email = followup.template(call)
    assert email.startswith("Hi Priya,")
    assert "questions about pricing" in email and "- send over the pricing breakdown today" in email
    assert 'Next step, as we agreed: "Let\'s schedule a demo next Tuesday."' in email
    assert email.endswith("Best,\nAlex")


def test_template_proposes_a_next_step_when_none_was_agreed():
    email = followup.template({"speakers": ["Alex"], "insights": [{"kind": "no_next_step", "title": "x"}]})
    assert "Hi there," in email and "follow-up call next week" in email


def test_llm_failure_falls_back_to_the_template(monkeypatch):
    class Broken:
        def complete(self, prompt):
            raise RuntimeError("model down")

    monkeypatch.setattr(followup, "create", lambda *a, **kw: Broken())
    call = {"speakers": ["Alex"], "insights": [], "segments": [{"start_s": 0, "speaker": "Alex", "text": "hi"}]}
    assert followup.draft(call, Settings(llm_provider="ollama"))["source"] == "template"


@pytest.mark.skipif(not DB_URL, reason="needs test Postgres")
def test_follow_up_endpoint(monkeypatch):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from callsight import auth, store
    from callsight.api import app

    monkeypatch.setenv("CALLSIGHT_DATABASE_URL", DB_URL)
    monkeypatch.setenv("CALLSIGHT_LLM_PROVIDER", "none")
    with store.connect(DB_URL) as conn:
        key = auth.create_key(conn, f"pytest-fu-{uuid.uuid4().hex[:8]}", "rep")
    c = TestClient(app, headers={"authorization": f"Bearer {key}"})
    call_id = c.post("/v1/analyze", json={"transcript": CALL}).json()["id"]
    res = c.get(f"/v1/calls/{call_id}/follow-up").json()
    assert res["source"] == "template" and res["email"].startswith("Hi Priya,")
    assert "pricing breakdown" in res["email"] and "demo next Tuesday" in res["email"]
    assert c.get(f"/v1/calls/{uuid.uuid4()}/follow-up").status_code == 404


@pytest.mark.skipif(not DB_URL, reason="needs test Postgres")
def test_comments_on_lines(monkeypatch):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from callsight import auth, store
    from callsight.api import app

    monkeypatch.setenv("CALLSIGHT_DATABASE_URL", DB_URL)
    org = f"pytest-cm-{uuid.uuid4().hex[:8]}"
    with store.connect(DB_URL) as conn:
        rep, peer = auth.create_key(conn, org, "rep"), auth.create_key(conn, org, "peer")
        boss = auth.create_key(conn, org, "boss", admin=True)
    r, p, b = (TestClient(app, headers={"authorization": f"Bearer {k}"}) for k in (rep, peer, boss))
    call_id = r.post("/v1/analyze", json={"transcript": CALL}).json()["id"]
    url = f"/v1/calls/{call_id}/comments"

    c1 = b.post(url, json={"segment_id": 2, "body": "  Nice save on price.  "}).json()
    assert (c1["segment_id"], c1["author"], c1["body"]) == (2, "key:boss", "Nice save on price.")
    c2 = r.post(url, json={"segment_id": 2, "body": "Thanks!"}).json()
    assert [c["body"] for c in r.get(f"/v1/calls/{call_id}").json()["comments"]] == ["Nice save on price.", "Thanks!"]

    assert r.post(url, json={"segment_id": 99, "body": "x"}).status_code == 404  # no such line
    assert r.post(url, json={"segment_id": 0, "body": " "}).status_code == 422
    assert p.delete(f"{url}/{c2['id']}").status_code == 403  # not the author
    assert b.delete(f"{url}/{c2['id']}").status_code == 204  # admins may
    assert r.delete(f"{url}/{c1['id']}").status_code == 403
    assert b.delete(f"{url}/{c1['id']}").status_code == 204
    assert b.delete(f"{url}/{c1['id']}").status_code == 404
    with store.connect(DB_URL) as conn:
        other = auth.create_key(conn, f"pytest-cm-{uuid.uuid4().hex[:8]}", "x")
    assert TestClient(app, headers={"authorization": f"Bearer {other}"}).post(
        url, json={"segment_id": 0, "body": "x"}).status_code == 404  # another org's call
