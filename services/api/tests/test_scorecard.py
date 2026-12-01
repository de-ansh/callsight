from callsight.models import Insight, Transcript
from callsight.providers.text_asr import TextTranscriptParser
from callsight.scorecard import call_stats, score, scorecard


def parse(text):
    return TextTranscriptParser().transcribe(text, "t")


GOOD = """[00:00] Alex: Hi Priya, what prompted the call?
[00:10] Priya: Our reps keep missing follow-ups after demos, and deals go quiet for weeks.
[00:20] Alex: How do you track them today?
[00:30] Priya: A shared spreadsheet, mostly, which nobody updates after the first week.
[00:40] Alex: Got it. Can we meet Monday at 4 to go deeper?
[00:50] Priya: Yes, that works.
"""


def test_stats_merge_turns_and_count_rep_questions():
    t = parse("[00:00] Alex: One.\n[00:30] Alex: Two?\n[01:30] Priya: Okay.\n[02:00] Alex: Right? Sure?\n")
    st = call_stats(t, "Alex")
    assert st["longest_monologue_s"] == 90  # 00:00 to Priya at 01:30, two lines merged into one turn
    assert st["questions"] == 3
    assert st["switches_per_min"] == 1.0    # 2 switches over 2 minutes
    assert st["talk_share"] == 0.8


def test_a_good_discovery_call_scores_full_marks():
    t = parse(GOOD)
    sc = scorecard(t, "Alex", [Insight(kind="next_step", title="")])
    assert sc["score"] == 100 and sum(r["weight"] for r in sc["rubric"]) == 100


def test_rubric_penalises_monologue_talk_share_and_no_next_step():
    st = {"rep": "A", "talk_share": 0.9, "longest_monologue_s": 200, "questions": 0, "switches_per_min": 0.5,
          "minutes": 5}
    sc = score(st, [Insight(kind="no_next_step", title="")])
    points = {r["key"]: r["points"] for r in sc["rubric"]}
    assert points == {"talk_share": 0, "monologue": 0, "questions": 0, "interactivity": 2, "next_step": 0}
    assert sc["score"] == 2


def test_empty_call_and_unknown_rep():
    assert scorecard(Transcript("t", []), "Alex", []) == {}
    assert scorecard(parse(GOOD), "Nobody", [])["rep"] == "Alex"  # falls back to the first speaker
