"""Rep conversation stats and a 0-100 call score built from them.

The targets follow common sales-coaching guidance (rep talks under about half the time, short
monologues, plenty of questions, frequent back-and-forth, a next step at the end). They have
not been validated against outcomes; treat the score as a coaching prompt, not a verdict.
"""

from __future__ import annotations

from typing import Any, Mapping

from .models import Insight, Transcript

WORDS_PER_SECOND = 2.5  # about 150 words a minute: estimates how long the final turn lasted


def _ramp(value: float, full: float, zero: float) -> float:
    """1.0 at `full`, 0.0 at `zero`, linear in between (works in either direction)."""
    t = (value - zero) / (full - zero)
    return max(0.0, min(1.0, t))


def call_stats(transcript: Transcript, rep: str) -> dict[str, Any]:
    """Per-call numbers for the rep. Empty for an empty transcript."""
    segs = transcript.segments
    if not segs:
        return {}
    # Merge consecutive lines by the same speaker into turns: (speaker, start, end).
    turns: list[list[Any]] = []
    for s in segs:
        if turns and turns[-1][0] == s.speaker:
            turns[-1][2] = s.text
            continue
        turns.append([s.speaker, s.start_s, s.text])
    spans = []
    for i, (speaker, start, last_text) in enumerate(turns):
        end = turns[i + 1][1] if i + 1 < len(turns) else start + len(last_text.split()) / WORDS_PER_SECOND
        spans.append((speaker, end - start))
    minutes = max(transcript.duration_s / 60, 1.0)
    return {
        "rep": rep,
        "talk_share": transcript.talk_share().get(rep, 0.0),
        "longest_monologue_s": round(max((d for who, d in spans if who == rep), default=0.0)),
        "questions": sum(s.text.count("?") for s in segs if s.speaker == rep),
        "switches_per_min": round((len(turns) - 1) / minutes, 1),
        "minutes": round(minutes, 1),
    }


# (key, label, weight). Weights sum to 100.
RUBRIC = (
    ("talk_share", "Rep talk share between 35% and 55%", 25),
    ("monologue", "Longest rep monologue under a minute", 20),
    ("questions", "Asked enough questions", 20),
    ("interactivity", "Frequent back-and-forth", 15),
    ("next_step", "Agreed a next step", 20),
)


DEFAULT_WEIGHTS = {key: weight for key, _, weight in RUBRIC}
GUIDANCE = {
    "talk_share": "Full points at 35–55% rep talk time. Points taper to zero at 15% and 80%.",
    "monologue": "Full points at 60 seconds or less. Points taper to zero at 180 seconds.",
    "questions": "The target is 0.3 questions per minute, with a minimum of 2 and a maximum of 12.",
    "interactivity": "Full points at 3 speaker switches per minute. Fewer switches earn partial points.",
    "next_step": "Full points when the analysis finds an agreed next step.",
}


def rubric_settings(weights: Mapping[str, int] | None) -> dict[str, Any]:
    active = DEFAULT_WEIGHTS if weights is None else weights
    return {"criteria": [
        {"key": key, "label": label, "description": GUIDANCE[key], "weight": active[key], "default_weight": default}
        for key, label, default in RUBRIC
    ]}


def score(
    stats: dict[str, Any], insights: list[Insight], *, weights: Mapping[str, int] | None = None,
) -> dict[str, Any]:
    """The rubric applied to `stats`: total 0-100 and each item's points."""
    if not stats:
        return {}
    share = stats["talk_share"]
    question_target = min(12, max(2, 0.3 * stats["minutes"]))  # about 11-14 in a 45-minute discovery call
    kinds = {i.kind for i in insights}
    fractions = {
        "talk_share": _ramp(share, 0.35, 0.15) if share < 0.35 else _ramp(share, 0.55, 0.80),
        "monologue": _ramp(stats["longest_monologue_s"], 60, 180),
        "questions": _ramp(stats["questions"], question_target, 0),
        "interactivity": _ramp(stats["switches_per_min"], 3, 0),
        "next_step": 1.0 if "next_step" in kinds else 0.0,
    }
    active = DEFAULT_WEIGHTS if weights is None else weights
    explanations = {
        **GUIDANCE,
        "questions": f'{stats["questions"]} asked. Target for this call is {question_target:g}.',
        "next_step": "An agreed next step was found." if "next_step" in kinds else "No agreed next step was found.",
    }
    items = [
        {
            "key": key, "label": label, "weight": active[key], "points": round(active[key] * fractions[key]),
            "explanation": explanations[key],
        }
        for key, label, _ in RUBRIC
    ]
    return {"score": sum(i["points"] for i in items), "rubric": items}


def scorecard(
    transcript: Transcript, rep: str | None, insights: list[Insight], *, weights: Mapping[str, int] | None = None,
) -> dict[str, Any]:
    """Stats plus score in one dict, as stored on the call (`calls.stats`)."""
    if not transcript.segments:
        return {}
    stats = call_stats(transcript, rep if rep in transcript.speakers else transcript.speakers[0])
    return {**stats, **score(stats, insights, weights=weights)}
