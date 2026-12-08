"""LLM provider for the Gemini Developer API (https://ai.google.dev). Uses only the stdlib."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request

from ..registry import register

DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com"
DEFAULT_MODEL = "gemini-3-flash-preview"
DEFAULT_EMBED_MODEL = "gemini-embedding-001"


def _http_error_message(exc: urllib.error.HTTPError) -> str:
    try:
        body = json.loads(exc.read().decode(errors="replace"))
        msg = (body.get("error") or {}).get("message")
        if msg:
            return str(msg)
    except Exception:
        pass
    return f"HTTP {exc.code}"


def check_key(
    api_key: str,
    model: str = DEFAULT_MODEL,
    *,
    base_url: str = DEFAULT_BASE_URL,
    timeout: float = 15.0,
) -> None:
    """Verify a Gemini API key and model name against the Gemini API."""
    key = api_key.strip()
    if not key:
        raise ValueError("Gemini API key is empty")
    chosen = (model or DEFAULT_MODEL).strip()
    url = f"{base_url.rstrip('/')}/v1beta/models/{urllib.parse.quote(chosen, safe='')}"
    request = urllib.request.Request(url, headers={"x-goog-api-key": key})
    try:
        with urllib.request.urlopen(request, timeout=timeout):
            return
    except urllib.error.HTTPError as exc:
        raise ValueError(f"Gemini rejected the key or model: {_http_error_message(exc)}") from exc
    except OSError as exc:
        raise ValueError(f"Could not reach Gemini API: {exc}") from exc


@register("llm", "gemini")
class GeminiLLM:
    name = "gemini"

    def __init__(
        self,
        *,
        api_key: str = "",
        model: str = DEFAULT_MODEL,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 120.0,
        **_: object,
    ) -> None:
        self.api_key = api_key.strip()
        self.model = (model or DEFAULT_MODEL).strip()
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def complete(self, prompt: str, *, json_mode: bool = False) -> str:
        if not self.api_key:
            raise ValueError("Gemini API key is not configured")
        payload: dict[str, object] = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        }
        if json_mode:
            payload["generationConfig"] = {"responseMimeType": "application/json"}
        url = f"{self.base_url}/v1beta/models/{urllib.parse.quote(self.model, safe='')}:generateContent"
        request = urllib.request.Request(
            url,
            data=json.dumps(payload).encode(),
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": self.api_key,
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                data = json.loads(response.read().decode())
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"Gemini API error ({_http_error_message(exc)})") from exc
        candidates = data.get("candidates") or []
        parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
        text = "".join(
            part["text"]
            for part in parts
            if isinstance(part, dict) and isinstance(part.get("text"), str) and not part.get("thought")
        )
        if not text:
            raise ValueError("Gemini returned no text output")
        return text


def gemini_embed(
    api_key: str,
    model: str,
    texts: list[str],
    *,
    task_type: str = "RETRIEVAL_DOCUMENT",
    base_url: str = DEFAULT_BASE_URL,
    timeout: float = 60.0,
) -> list[list[float]]:
    """One vector per text from Gemini's batchEmbedContents endpoint."""
    if not texts:
        return []
    key = api_key.strip()
    if not key:
        raise ValueError("Gemini API key is not configured")
    chosen = (model or DEFAULT_EMBED_MODEL).strip()
    url = f"{base_url.rstrip('/')}/v1beta/models/{urllib.parse.quote(chosen, safe='')}:batchEmbedContents"
    payload = {
        "requests": [
            {
                "model": f"models/{chosen}",
                "content": {"parts": [{"text": text}]},
                "taskType": task_type,
            }
            for text in texts
        ]
    }
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": key,
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.loads(response.read().decode())
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Gemini embedding error ({_http_error_message(exc)})") from exc
    vectors = [list(item["values"]) for item in (data.get("embeddings") or [])]
    if len(vectors) != len(texts):
        raise ValueError(f"Gemini returned {len(vectors)} embeddings for {len(texts)} texts")
    return vectors
