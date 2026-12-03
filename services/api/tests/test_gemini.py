import io
import json
import os
import urllib.error
import urllib.request
from contextlib import nullcontext

import pytest

from callsight import auth, followup, store
from callsight.config import Settings
from callsight.providers import gemini_llm
from callsight.service import analyze_text

DB_URL = os.environ.get("CALLSIGHT_TEST_DATABASE_URL")


class _FakeResponse:
    def __init__(self, payload: dict):
        self._data = json.dumps(payload).encode()

    def read(self) -> bytes:
        return self._data

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def test_gemini_llm_sends_header_and_parses_text(monkeypatch):
    seen = {}

    def fake_urlopen(req, timeout=0):
        seen["url"] = req.full_url
        seen["headers"] = {k.lower(): v for k, v in req.header_items()}
        seen["body"] = json.loads(req.data.decode())
        seen["timeout"] = timeout
        return _FakeResponse(
            {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": "internal thought", "thought": True},
                                {"text": '{"objections": [], "sentiment_shifts": []}'},
                            ]
                        }
                    }
                ]
            }
        )

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    llm = gemini_llm.GeminiLLM(api_key="AIza_secret_123", model="gemini-3-flash-preview")
    out = llm.complete("hello", json_mode=True)

    assert out == '{"objections": [], "sentiment_shifts": []}'
    assert seen["url"] == "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent"
    assert "AIza_secret_123" not in seen["url"]
    assert seen["headers"]["x-goog-api-key"] == "AIza_secret_123"
    assert seen["body"]["generationConfig"] == {"responseMimeType": "application/json"}


def test_gemini_llm_requires_key_and_hides_key_on_error(monkeypatch):
    with pytest.raises(ValueError, match="not configured"):
        gemini_llm.GeminiLLM(api_key="").complete("hi")

    def fail_http(req, timeout=0):
        raise urllib.error.HTTPError(
            req.full_url,
            403,
            "Forbidden",
            {},
            io.BytesIO(b'{"error": {"message": "API key not valid"}}'),
        )

    monkeypatch.setattr(urllib.request, "urlopen", fail_http)
    with pytest.raises(RuntimeError, match="API key not valid") as exc:
        gemini_llm.GeminiLLM(api_key="AIza_super_secret").complete("hi")
    assert "AIza_super_secret" not in str(exc.value)


def test_settings_from_env_gemini():
    s1 = Settings.from_env({"CALLSIGHT_LLM_PROVIDER": "gemini", "GEMINI_API_KEY": "AIza_fallback", "CALLSIGHT_GEMINI_MODEL": "gemini-4-hydrogen"})
    assert s1.llm_provider == "gemini"
    assert s1.gemini_api_key == "AIza_fallback"
    assert s1.gemini_model == "gemini-4-hydrogen"

    s2 = Settings.from_env({"CALLSIGHT_GEMINI_API_KEY": "AIza_primary", "GEMINI_API_KEY": "AIza_fallback"})
    assert s2.gemini_api_key == "AIza_primary"
    assert s2.gemini_model == "gemini-3-flash-preview"


def test_analyze_and_followup_use_gemini(monkeypatch):
    calls = []

    def fake_urlopen(req, timeout=0):
        body = json.loads(req.data.decode())
        calls.append(body)
        if body.get("generationConfig"):
            text = json.dumps({"objections": [{"type": "pricing", "line": 1}], "sentiment_shifts": []})
        else:
            text = "Thanks for joining today. I'll send the breakdown shortly."
        return _FakeResponse({"candidates": [{"content": {"parts": [{"text": text}]}}]})

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    settings = Settings(llm_provider="gemini", gemini_api_key="AIza_test", gemini_model="gemini-3-flash-preview")
    report = analyze_text("[00:00] Alex: Hi\n[00:10] Priya: That costs more than we budgeted.", settings=settings)
    assert any(i.kind == "pricing_objection" for i in report.insights)

    draft = followup.draft(
        {
            "speakers": ["Alex", "Priya"],
            "rep_speaker": "Alex",
            "segments": [{"start_s": 0, "speaker": "Alex", "text": "Hi"}],
            "insights": [],
        },
        settings,
    )
    assert draft["source"] == "llm"
    assert "Thanks for joining today" in draft["email"]


def test_gemini_settings_endpoint_admin_and_secret_key_checks(monkeypatch):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from callsight.api import app, require_key
    from callsight.auth import Principal

    monkeypatch.setenv("CALLSIGHT_DATABASE_URL", "postgresql://unused@127.0.0.1:1/x")
    monkeypatch.setattr(store, "connect", lambda url: nullcontext(None))
    monkeypatch.setattr(store, "org_gemini_config", lambda conn, org_id: {"api_key_enc": None, "model": None})

    client = TestClient(app)

    # Non-admin cannot modify Gemini settings
    app.dependency_overrides[require_key] = lambda: Principal("00000000-0000-0000-0000-000000000001", "user:rep@acme.com", admin=False)
    try:
        assert client.put("/v1/settings/gemini", json={"api_key": "AIza_x"}).status_code == 403
        # Admin without CALLSIGHT_SECRET_KEY gets clear 400
        app.dependency_overrides[require_key] = lambda: Principal("00000000-0000-0000-0000-000000000001", "user:admin@acme.com", admin=True)
        monkeypatch.delenv("CALLSIGHT_SECRET_KEY", raising=False)
        res = client.put("/v1/settings/gemini", json={"api_key": "AIza_x"})
        assert res.status_code == 400
        assert "CALLSIGHT_SECRET_KEY" in res.json()["detail"]
    finally:
        app.dependency_overrides.pop(require_key, None)


@pytest.mark.skipif(not DB_URL, reason="needs test Postgres")
def test_org_gemini_key_roundtrip_and_removal(monkeypatch):
    pytest.importorskip("fastapi")
    import uuid
    from fastapi.testclient import TestClient

    from callsight.api import app

    monkeypatch.setenv("CALLSIGHT_DATABASE_URL", DB_URL)
    monkeypatch.setenv("CALLSIGHT_SECRET_KEY", "test-secret-key-for-gemini")
    monkeypatch.setattr(gemini_llm, "check_key", lambda key, model: None)

    name = f"pytest-gemini-{uuid.uuid4().hex[:8]}"
    with store.connect(DB_URL) as conn:
        admin_key = auth.create_key(conn, name, "admin", admin=True)
        org_row = conn.execute("SELECT id FROM orgs WHERE name = %s", (name,)).fetchone()

    client = TestClient(app, headers={"authorization": f"Bearer {admin_key}"})
    assert client.get("/v1/settings/gemini").json()["configured"] is False

    saved = client.put("/v1/settings/gemini", json={"api_key": "AIza_org_secret", "model": "gemini-4-hydrogen"})
    assert saved.status_code == 200
    assert saved.json() == {
        "configured": True,
        "env_configured": False,
        "model": "gemini-4-hydrogen",
        "default_model": "gemini-3-flash-preview",
    }

    with store.connect(DB_URL) as conn:
        resolved = auth.settings_for_org(conn, org_row["id"], Settings.from_env())
    assert resolved.llm_provider == "gemini"
    assert resolved.gemini_api_key == "AIza_org_secret"
    assert resolved.gemini_model == "gemini-4-hydrogen"

    cleared = client.put("/v1/settings/gemini", json={"api_key": ""})
    assert cleared.status_code == 200
    assert cleared.json()["configured"] is False
