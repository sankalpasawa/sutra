"""D702 (P209, improvement 7): the first plan's own notes (j2_realization's log) become plain progress lines in the chat, so a planning of
many minutes is never silent; notes the owner has no use for stay out."""
import time

from test_engine_patches import FT, inbox_run, j2ft  # noqa: F401  (fixtures used by name)


def test_planning_notes_become_plain_lines_and_the_rest_stay_out(j2ft, inbox_run):
    run = inbox_run
    run.plan_t0 = time.time() - 125
    before = len(run.chat)
    for note in ("  adaptation: 95s", "  judge: 40s", "  round 1: 2 below 0.80: a, b", "  inputs wired by code: W-1", "  plan faults: 1; sent back once"):
        run._plan_progress(note)
    lines = [m["text"] for m in run.chat[before:]]
    assert lines == ["Planning: a draft of the plan is written (2 minute(s) so far).",
                     "Planning: the plan was checked, part by part (2 minute(s) so far).",
                     "Planning: some parts scored low and are being rewritten (2 minute(s) so far)."]
