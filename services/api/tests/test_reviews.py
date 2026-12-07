import os
from uuid import uuid4

from fastapi.testclient import TestClient

from callsight import auth, store
from callsight.api import app


def test_review_lifecycle_and_organization_scope(client, org):
    db_url = os.environ["CALLSIGHT_TEST_DATABASE_URL"]
    domain = f"reviews-{uuid4().hex}.example"
    email = f"coach@{domain}"
    coach = f"user:{email}"
    with store.connect(db_url) as conn:
        auth.allow_domain(conn, org["name"], domain)
        store.audit(conn, org["id"], coach, "user.sign_in", email)
        outsider = auth.create_key(conn, f"other-{uuid4().hex}", "outsider")
        call_id = str(conn.execute(
            "INSERT INTO calls (org_id, external_id) VALUES (%s, 'Renewal') RETURNING id",
            (org["id"],),
        ).fetchone()["id"])
        unflagged = str(conn.execute(
            "INSERT INTO calls (org_id, external_id) VALUES (%s, 'Regular call') RETURNING id",
            (org["id"],),
        ).fetchone()["id"])
        conn.execute(
            "INSERT INTO insights (call_id, idx, kind, severity, title) VALUES (%s, 0, 'pricing_objection', 'medium', 'Pricing')",
            (call_id,),
        )

    url = f"/v1/calls/{call_id}/review"
    queue = client.get("/v1/reviews").json()
    assert coach in queue["assignees"]
    assert call_id in [row["id"] for row in queue["calls"]]
    assert unflagged not in [row["id"] for row in queue["calls"]]
    other = TestClient(app, headers={"authorization": f"Bearer {outsider}"})
    assert other.get("/v1/reviews").json()["calls"] == []
    assert other.patch(url, json={"reviewed": True}).status_code == 404

    assert client.patch(url, json={"assignee": "user:outsider@example.org"}).status_code == 422
    assert client.patch(url, json={"assignee": coach}).json()["assignee"] == coach
    assert client.get("/v1/reviews?view=mine").json()["calls"] == []
    me = client.get("/auth/me").json()["subject"]
    assert client.patch(url, json={"assignee": me}).json()["assignee"] == me
    state = client.patch(url, json={"due_on": "2027-01-12"}).json()
    assert state["assignee"] == me and state["due_on"] == "2027-01-12"
    mine = client.get("/v1/reviews?view=mine").json()["calls"]
    assert [(row["id"], row["medium_count"]) for row in mine] == [(call_id, 1)]
    assert client.patch(url, json={"due_on": "2027-02-30"}).status_code == 422

    completed = client.patch(url, json={"reviewed": True}).json()
    assert completed["reviewed_at"] and completed["reviewed_by"] == "key:pytest"
    assert client.patch(url, json={"reviewed": True}).json() == completed
    assert call_id not in [row["id"] for row in client.get("/v1/reviews").json()["calls"]]
    assert client.get("/v1/reviews?view=reviewed").json()["calls"][0]["id"] == call_id

    reopened = client.patch(url, json={"reviewed": False, "due_on": None, "assignee": None}).json()
    assert reopened == {"assignee": None, "due_on": None, "reviewed_at": None, "reviewed_by": None}
    assert call_id in [row["id"] for row in client.get("/v1/reviews").json()["calls"]]
