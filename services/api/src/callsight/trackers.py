"""Trackers: phrases an organization watches for on every call, matched when calls are read.

Matching is case-insensitive on whole words, so "AI" does not match "said". The same rule runs in
Python (one call) and in Postgres (counts for Trends) so both agree.
"""

from __future__ import annotations

import re
from typing import Any

MAX_HITS = 20


def _alternation(phrases: list[str]) -> str:
    return "(?:" + "|".join(re.escape(p) for p in phrases) + ")"


def sql_pattern(phrases: list[str]) -> str:
    """For Postgres `~*` (its regex flavour has no lookbehind, so the edges are matched as groups)."""
    return f"(^|[^[:alnum:]_]){_alternation(phrases)}($|[^[:alnum:]_])"


def matches(trackers: list[dict[str, Any]], segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Each tracker with at least one hit: {name, count, hits: [{segment_id, start_s, speaker, quote}]}."""
    found = []
    for t in trackers:
        pattern = re.compile(rf"(?<!\w){_alternation(t['phrases'])}(?!\w)", re.I)
        hits = [s for s in segments if pattern.search(s["text"])]
        if hits:
            found.append({"name": t["name"], "count": len(hits), "hits": [
                {"segment_id": s["id"], "start_s": s["start_s"], "speaker": s["speaker"], "quote": s["text"]}
                for s in hits[:MAX_HITS]]})
    return found
