"""A follow-up email draft for a stored call, for the rep to edit and send.

With an LLM configured the model writes it from the transcript; otherwise (or if the model fails) it
is assembled from what the analyzers found: the concerns raised, the rep's commitments and the agreed
next step. Nothing is sent or stored.
"""

from __future__ import annotations

import logging
import re
from typing import Any

from .config import Settings
from .models import format_timestamp
from .registry import create, load_builtins

log = logging.getLogger(__name__)
MAX_PROMPT_CHARS = 12_000
_CONCERNS = {"pricing_objection": "pricing", "timing_objection": "timing", "authority_objection": "getting approval",
             "need_objection": "whether you need this"}
_PROMISE = re.compile(r"^(?:I'll|I will|let me|I'm going to|I am going to)\s+", re.I)

PROMPT = """Write a short follow-up email from {rep} (the salesperson) to {customer} after the sales call below.
Thank them, recap what matters to them, list what {rep} promised to do, and confirm the next step.
Use only facts stated in the transcript; if no next step was agreed, propose one politely.
Plain text, no subject line, at most 150 words. Sign it "{rep}".

Transcript:
{transcript}

Email:"""


def _rep_and_customer(call: dict[str, Any]) -> tuple[str, str]:
    speakers = call.get("speakers") or []
    rep = call.get("rep_speaker") or (call.get("stats") or {}).get("rep") or (speakers[0] if speakers else "")
    others = [s for s in speakers if s != rep]
    return rep or "Your rep", " and ".join(others) if others else "there"


def template(call: dict[str, Any]) -> str:
    rep, customer = _rep_and_customer(call)
    kinds: dict[str, list[dict[str, Any]]] = {}
    for i in call.get("insights") or []:
        kinds.setdefault(i["kind"], []).append(i)
    lines = [f"Hi {customer},", "", "Thanks for your time today."]
    concerns = [label for kind, label in _CONCERNS.items() if kind in kinds]
    if concerns:
        lines.append(f"I heard your questions about {' and '.join(concerns)}, and I'll make sure we address them.")
    promises = [_PROMISE.sub("", i["title"]).rstrip(".") for i in kinds.get("action_item", [])[:5]]
    if promises:
        lines += ["", "As promised, I will:", *(f"- {p}" for p in promises)]
    step = (kinds.get("next_step") or [{}])[0].get("evidence") or []
    lines.append("")
    if step:
        lines.append(f'Next step, as we agreed: "{step[-1]["quote"]}"')
    else:
        lines.append("Would you be open to a short follow-up call next week to keep things moving?")
    return "\n".join([*lines, "", "Best,", rep])


def draft(call: dict[str, Any], settings: Settings) -> dict[str, str]:
    """{"email": text, "source": "llm" | "template"}."""
    if settings.llm_provider != "none" and call.get("segments"):
        rep, customer = _rep_and_customer(call)
        transcript = "\n".join(f"[{format_timestamp(s['start_s'])}] {s['speaker']}: {s['text']}" for s in call["segments"])
        try:
            load_builtins()
            llm = create("llm", settings.llm_provider, base_url=settings.ollama_url, model=settings.ollama_model)
            email = llm.complete(PROMPT.format(rep=rep, customer=customer, transcript=transcript[:MAX_PROMPT_CHARS])).strip()
            if email:
                return {"email": email, "source": "llm"}
        except Exception:  # a failing model still leaves the rep a draft
            log.exception("LLM follow-up failed; using the template")
    return {"email": template(call), "source": "template"}
