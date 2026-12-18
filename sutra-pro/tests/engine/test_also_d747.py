"""D747 (P242): every function's reply may carry also: [{to, do}], what it decided that another function (or itself in a later turn) must act
on and that no other field of its reply carries out (run j2-20261217-100746-f501: Identity told Adaptation it would add items 18 to 20, in a
reply with no field for that, so nothing happened). Code hands each one to that function's next turns until its also_done names it; the run's
end says which were never acted on."""
import json
import os

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def ask(run, fn, reply, task="decide"):
    return run.call(fn, '{"x": int}', task, lambda: json.dumps(reply))


def formats(monkeypatch, mod):
    seen = []
    real = mod.system_prompt
    monkeypatch.setattr(mod, "system_prompt", lambda fn, fmt, *a: seen.append(fmt) or real(fn, fmt, *a))
    return seen


def test_every_function_format_offers_also(j2ft, inbox_run, monkeypatch):
    seen = formats(monkeypatch, j2ft)
    ask(inbox_run, "priority", {"x": 1})
    assert '"also"' in seen[0] and '"also_done"' in seen[0]


def test_a_request_reaches_the_function_it_names_until_it_says_it_acted(inbox_run):
    ask(inbox_run, "adaptation", {"x": 1, "also": [{"to": "Identity", "do": "add items 18 to 20 to the checklist"},
                                                   {"to": "nobody", "do": "lost"}, {"to": "audit", "do": ""}, "not a request"]})
    asks = inbox_run.also_asks
    assert [(a["id"], a["from"], a["to"], a["status"]) for a in asks] == [("A-1", "adaptation", "identity", "open")]
    assert json.load(open(os.path.join(inbox_run.dir, "also.json")))[0]["do"] == "add items 18 to 20 to the checklist"
    assert any("A-1: add items 18 to 20" in str(m.get("text")) for m in inbox_run.chat)
    assert "REQUESTS FROM THE TEAM" not in inbox_run._also_inbox("priority")      # only the function it names sees it
    assert "add items 18 to 20" in inbox_run._also_inbox("identity")
    ask(inbox_run, "priority", {"x": 1, "also_done": ["A-1"]})      # another function cannot close it
    assert asks[0]["status"] == "open"
    ask(inbox_run, "identity", {"x": 1, "also_done": ["A-1"]})
    assert asks[0]["status"] == "done" and inbox_run._also_inbox("identity") == ""


def test_a_request_to_identity_gives_identity_a_turn_d755(inbox_run):
    """D755 (P249): Identity has no turn while work is built, so pulse-slack-24's A-2..A-5 to Identity were never answered and W-9 was
    held. A request to Identity now takes the question path (board_asks): Identity takes it after this turn, then the flow resumes."""
    ask(inbox_run, "coordination", {"x": 1, "also": [{"to": "identity", "do": "rule on the Slack scope"},
                                                     {"to": "priority", "do": "price W-9 again"}]})
    assert inbox_run.board_asks == [{"frm": "coordination", "question": "A-1: rule on the Slack scope"}]
    ask(inbox_run, "identity", {"x": 1, "also": [{"to": "identity", "do": "check it again next turn"}]})
    assert len(inbox_run.board_asks) == 1, "Identity's note to itself is not a question to itself"


def test_a_reply_without_also_changes_nothing(inbox_run):
    ask(inbox_run, "identity", {"x": 1})
    assert not inbox_run.__dict__.get("also_asks")
    assert not os.path.exists(os.path.join(inbox_run.dir, "also.json"))


def test_the_runs_end_says_which_requests_were_never_acted_on(inbox_run):
    ask(inbox_run, "audit", {"x": 1, "also": [{"to": "coordination", "do": "rerun W-3's tests"}]})
    inbox_run._also_open_note()
    assert [e for e in inbox_run.events if e["type"] == "also_open" and "rerun W-3's tests" in e["detail"]]
    assert any("never acted on" in str(m.get("text")) for m in inbox_run.chat)
