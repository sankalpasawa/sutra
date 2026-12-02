"""P60 (D478), bug B2 of the Pulse runs: the charter's facts reach the planner and the judge word for word. Before it the
charter text they read held no fact field, so the planner filed them as open ("the text shown to the planner does not list
them"). A fact still to be confirmed arrives word for word too, on its own line, labelled as not confirmed. Made-up data."""
from test_engine_patches import j2, mock_mode  # noqa: F401

FACT = "Pulse looks back 60 days; a thread older than that is closed"
EXACT = "The digest is posted to #pulse-main at 09:30 IST; never before 09:00"
CONFIRMED = "Hold replies go out only on working days; Saturday is not one"
OPEN = "The team lead's mailbox is lead@example.invalid; the alias may change"
GOAL = {"statement": "Build Pulse.", "done_when": ["Pulse posts the digest", "Pulse holds replies"],
        "facts": [FACT], "exact_facts": [{"fact": EXACT, "item": 1}],
        "confirmed_facts": [{"criterion": "Pulse holds replies", "fact": CONFIRMED}],
        "to_be_confirmed": [{"criterion": "Pulse posts the digest", "fact": OPEN}]}
PLAN = {"workflows": [{"name": "Build pulse.py", "goal": "x", "delivers": [1, 2], "inputs_from": []}]}


def test_the_planner_and_the_judge_read_every_charter_fact_word_for_word(j2):
    r = j2.j2_realization
    texts = {"charter": r.charter_text(GOAL), "plan": r.plan_task(GOAL, False),
             "revise": r.revise_task(GOAL, False, PLAN, {}), "judge": r.judge_task(GOAL, PLAN, {}, False)}
    for who, text in texts.items():
        lines = text.splitlines()
        for fact in (FACT, EXACT, CONFIRMED, OPEN):
            assert f"  - {fact}" in lines or f"  - {fact} (item 1)" in lines, (who, fact)
        head = lines[lines.index(f"  - {OPEN}") - 1]
        assert "TO BE CONFIRMED" in head and "not confirmed" in head, (who, head)
        for fact in (FACT, EXACT, CONFIRMED):      # a confirmed fact is never under the unconfirmed heading
            assert lines.index(next(x for x in lines if x.startswith(f"  - {fact}"))) < lines.index(head), (who, fact)


def test_a_charter_without_facts_reads_as_before(j2):
    text = j2.j2_realization.charter_text({"statement": "Build Pulse.", "done_when": ["Pulse posts the digest"],
                                           "open_inputs": ["the channel name"]})
    assert text == "STATEMENT: Build Pulse.\nDONE WHEN:\n  1. Pulse posts the digest\nOPEN_INPUTS: the channel name"
