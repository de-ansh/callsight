import os
import uuid

import pytest

from callsight import trackers

DB_URL = os.environ.get("CALLSIGHT_TEST_DATABASE_URL")
SEGS = [
    {"id": 0, "start_s": 0, "speaker": "Alex", "text": "As I said, our AI writes the notes."},
    {"id": 1, "start_s": 9, "speaker": "Priya", "text": "We'd need a Security Review first."},
    {"id": 2, "start_s": 20, "speaker": "Priya", "text": "Is there a discount? Discounted plans?"},
]


def test_matches_whole_words_any_case():
    found = trackers.matches([
        {"name": "AI", "phrases": ["AI"]},
        {"name": "Security", "phrases": ["security review", "SOC 2"]},
        {"name": "Discount", "phrases": ["discount"]},
        {"name": "Nothing", "phrases": ["pen test"]},
    ], SEGS)
    assert [(t["name"], t["count"]) for t in found] == [("AI", 1), ("Security", 1), ("Discount", 1)]
    assert found[0]["hits"][0]["segment_id"] == 0  # "AI", not the "ai" in "said"
    assert found[1]["hits"][0] == {"segment_id": 1, "start_s": 9, "speaker": "Priya",
                                   "quote": "We'd need a Security Review first."}


@pytest.mark.skipif(not DB_URL, reason="needs test Postgres")
def test_postgres_pattern_agrees_with_python():
    from callsight import store

    phrases = ["AI", "security review", "$10k", "C++"]
    texts = ["our AI", "said", "the security review.", "security reviewer", "about $10k now", "we use C++", "C++x"]
    with store.connect(DB_URL) as conn:
        in_pg = [conn.execute("SELECT %s ~* %s AS m", (t, trackers.sql_pattern(phrases))).fetchone()["m"] for t in texts]
    in_py = [bool(trackers.matches([{"name": "x", "phrases": phrases}], [{"id": 0, "start_s": 0, "speaker": "a", "text": t}]))
             for t in texts]
    assert in_pg == in_py == [True, False, True, False, True, True, False]


@pytest.mark.skipif(not DB_URL, reason="needs test Postgres")
def test_trackers_apply_to_past_calls_and_trends(monkeypatch):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from callsight import auth, store
    from callsight.api import app

    monkeypatch.setenv("CALLSIGHT_DATABASE_URL", DB_URL)
    with store.connect(DB_URL) as conn:
        key = auth.create_key(conn, f"pytest-tr-{uuid.uuid4().hex[:8]}", "rep")
    c = TestClient(app, headers={"authorization": f"Bearer {key}"})
    call_id = c.post("/v1/analyze", json={"transcript": "[00:00] Alex: Hi\n[00:05] Priya: Security review is a must."
                                          " Security review again.\n[00:09] Priya: Any discount?"}).json()["id"]
    assert c.get(f"/v1/calls/{call_id}").json()["trackers"] == []

    res = c.put("/v1/settings", json={"trackers": [{"name": "Security", "phrases": ["security review", "SOC 2"]},
                                                   {"name": "Discount", "phrases": ["discount", "discount"]}]})
    assert res.json()["trackers"][1] == {"name": "Discount", "phrases": ["discount"]}
    c.put("/v1/settings", json={"competitors": ["Gong"]})  # leaves trackers alone
    assert len(c.get("/v1/settings").json()["trackers"]) == 2

    found = c.get(f"/v1/calls/{call_id}").json()["trackers"]  # the call was analyzed before the trackers existed
    assert [(t["name"], t["count"]) for t in found] == [("Security", 1), ("Discount", 1)]
    assert c.get("/v1/trends").json()["trackers"] == [{"name": "Security", "calls": 1, "mentions": 1},
                                                       {"name": "Discount", "calls": 1, "mentions": 1}]

    dup = [{"name": "X", "phrases": ["a"]}, {"name": "x", "phrases": ["b"]}]
    assert c.put("/v1/settings", json={"trackers": dup}).status_code == 422
    assert c.put("/v1/settings", json={"trackers": [{"name": "Empty", "phrases": []}]}).status_code == 422
