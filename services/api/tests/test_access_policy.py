import os

from fastapi.testclient import TestClient

from callsight import auth, store
from callsight.api import app

CSRF = {"x-callsight-csrf": "1"}
TRANSCRIPT = "[00:00] Rep: Hello.\n[00:05] Buyer: Thanks for calling."


def keyed(token):
    return TestClient(app, headers={"authorization": f"Bearer {token}"})


def test_scoped_key_permissions_and_expiry(client, org):
    def create(purpose):
        result = client.post("/v1/keys", json={"name": purpose, "purpose": purpose, "expires_in_days": 7})
        assert result.status_code == 201 and result.headers["cache-control"] == "no-store"
        data = result.json()
        assert data["expires_at"] and data["purpose"] == purpose
        return data

    ingest, read, export, member = (create(purpose) for purpose in ("import", "read", "export", "workspace"))
    assert client.post("/v1/keys", json={"name": "bad", "purpose": "read", "admin": True}).status_code == 422
    assert client.post("/v1/keys", json={"name": "bad", "expires_in_days": 0}).status_code == 422
    imported = keyed(ingest["key"]).post("/v1/analyze", json={"transcript": TRANSCRIPT})
    assert imported.status_code == 200
    call_url = f"/v1/calls/{imported.json()['id']}"
    assert keyed(ingest["key"]).get(call_url).status_code == 403
    assert keyed(read["key"]).get(call_url).status_code == 200
    assert keyed(read["key"]).get("/v1/settings").status_code == 403
    assert keyed(read["key"]).post("/v1/analyze", json={"transcript": TRANSCRIPT}).status_code == 403
    assert keyed(read["key"]).post("/v1/calls/upload", files={"file": ("call.wav", b"audio")}).status_code == 403
    assert keyed(read["key"]).patch(f"{call_url}/review", json={"reviewed": True}).status_code == 403
    assert keyed(export["key"]).get("/v1/export/calls.csv").status_code == 200
    assert keyed(export["key"]).get(call_url).status_code == 403
    regular = keyed(member["key"])
    assert regular.get(call_url).status_code == 200
    assert regular.delete(call_url).status_code == 403
    assert regular.get("/v1/export/calls.csv").status_code == 403
    assert regular.get("/v1/audit").status_code == 403
    assert regular.post("/v1/reanalysis").status_code == 403

    with store.connect(os.environ["CALLSIGHT_TEST_DATABASE_URL"]) as conn:
        conn.execute("UPDATE api_keys SET expires_at = now() WHERE id = %s", (read["id"],))
    assert keyed(read["key"]).get(call_url).status_code == 401
    listed = next(row for row in client.get("/v1/access").json()["keys"] if row["id"] == read["id"])
    assert listed["expired"] and "key" not in listed and "key_hash" not in listed


def test_api_keys_cannot_be_used_for_browser_sign_in(client):
    made = client.post("/v1/keys", json={"name": "browser", "purpose": "workspace"}).json()
    scoped = client.post("/v1/keys", json={"name": "reader", "purpose": "read"}).json()
    browser = TestClient(app)
    header = {"authorization": f"Bearer {made['key']}"}
    assert browser.post("/auth/key", headers=header).status_code == 404
    assert browser.post("/auth/key", headers={**CSRF, "authorization": f"Bearer {scoped['key']}"}).status_code == 404
    assert browser.post("/auth/key", headers={**header, **CSRF}).status_code == 404


def test_equal_key_names_do_not_share_comment_ownership(client, org):
    with store.connect(os.environ["CALLSIGHT_TEST_DATABASE_URL"]) as conn:
        first, _ = auth.add_key(conn, org["id"], "same-name", False, "test")
        second, _ = auth.add_key(conn, org["id"], "same-name", False, "test")
    author, lookalike = keyed(first), keyed(second)
    call = client.post("/v1/analyze", json={"transcript": TRANSCRIPT}).json()
    comments = f"/v1/calls/{call['id']}/comments"
    comment = author.post(comments, json={"segment_id": 0, "body": "Owned by the first key."}).json()
    url = f"{comments}/{comment['id']}"
    assert lookalike.delete(url).status_code == 403
    assert author.delete(url).status_code == 204
