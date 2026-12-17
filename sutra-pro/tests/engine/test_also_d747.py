"""D747 (P242): with J2_ALSO=1 every function's reply may carry also: [{to, do}], what it decided that another function (or itself in a later
turn) must act on and that no other field of its reply carries out (run j2-20261217-100746-f501: Identity told Adaptation it would add items 18
to 20, in a reply with no field for that, so nothing happened). Code hands each one to that function's next turns until its also_done names it;
the run's end says which were never acted on. Off (the default), no format or prompt changes."""
import json
import os

from test_engine_patches import inbox_run, j2ft  # noqa: F401


def ask(run, fn, reply, task="decide"):
    return run.call(fn, '{"x": int}', task, lambda: json.dumps(reply))


def last_call(run):
    return run.call_log[-1]


def formats(monkeypatch, mod):
    seen = []
    real = mod.system_prompt
    monkeypatch.setattr(mod, "system_prompt", lambda fn, fmt, *a: seen.append(fmt) or real(fn, fmt, *a))
    return seen


def test_the_format_offers_also_only_when_on(j2ft, inbox_run, monkeypatch):
    seen = formats(monkeypatch, j2ft)
    monkeypatch.delenv("J2_ALSO", raising=False)
    ask(inbox_run, "priority", {"x": 1})
    monkeypatch.setenv("J2_ALSO", "1")
    ask(inbox_run, "priority", {"x": 1})
    assert '"also"' not in seen[0] and '"also"' in seen[1] and '"also_done"' in seen[1]


def test_off_nothing_changes(inbox_run, monkeypatch):
    monkeypatch.delenv("J2_ALSO", raising=False)
    ask(inbox_run, "identity", {"x": 1, "also": [{"to": "identity", "do": "add items 18 to 20"}]})
    assert not inbox_run.__dict__.get("also_asks")
    assert not os.path.exists(os.path.join(inbox_run.dir, "also.json"))


def test_a_request_reaches_the_function_it_names_until_it_says_it_acted(inbox_run, monkeypatch):
    monkeypatch.setenv("J2_ALSO", "1")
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


def test_the_runs_end_says_which_requests_were_never_acted_on(inbox_run, monkeypatch):
    monkeypatch.setenv("J2_ALSO", "1")
    ask(inbox_run, "audit", {"x": 1, "also": [{"to": "coordination", "do": "rerun W-3's tests"}]})
    inbox_run._also_open_note()
    assert [e for e in inbox_run.events if e["type"] == "also_open" and "rerun W-3's tests" in e["detail"]]
    assert any("never acted on" in str(m.get("text")) for m in inbox_run.chat)
