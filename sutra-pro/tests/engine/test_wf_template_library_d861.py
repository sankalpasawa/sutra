"""D861, D873: a workflow template whose files passed is kept in the library, and Adaptation picks the ones the next plan is shown. Offline only."""
import json
from types import SimpleNamespace

import pytest

from sutra_app.engine import wf_template_lib as T

RULE = {"rule": "defines", "names": ["fetch"], "from": "done_test"}
TPL = {"schema": "workflow-template/1", "files": [{"path": "mail/reader.py", "format": "python", "rules": [RULE]}],
       "unchecked": [{"from": "goal", "why": "seen in the run"}]}
PURPOSE = "Read the mailbox through the Gmail service"


class Run:
    def __init__(self, tmp, rec=None, goal="", picks=()):
        self.asked, self.picks = [], list(picks)
        self.dir, self.rec, self.goal, self.request, self.said, self.chat = tmp / "j2-1", rec, {"statement": goal, "done_when": []}, "", [], []

    def _tpl_read(self, name):
        return self.rec

    def call(self, fn, fmt, task, mock, **kw):
        self.asked.append(task)
        return {"picks": self.picks}

    def _event(self, who, kind, text):
        self.said.append((kind, text))

    def post(self, who, text, **kw):
        self.chat.append(text)


@pytest.fixture(autouse=True)
def on(monkeypatch, tmp_path):
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", "1")
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))


def rec(t=None, **kw):
    return {"workflow": "W-1", "plan": "Gmail reader", "template": t or TPL, "sha": {"mail/reader.py": "a" * 64}, **kw}


def keep(tmp, r, ok=True):
    run = Run(tmp, r)
    T.keep(run, {"id": "W-1", "name": "Gmail reader", "purpose": PURPOSE}, ok)
    return run


def test_a_template_that_passed_is_kept_with_its_readable_text(tmp_path):
    run = keep(tmp_path, rec())
    got = T.load("gmail-reader")
    assert got["version"] == 1 and got["versions"][0]["template"] == TPL and got["versions"][0]["made_by"] == {"run": "j2-1", "workflow": "W-1"}
    assert run.said == [("template_kept", "W-1: gmail-reader v1")] and not run.chat
    text = (tmp_path / "library" / T.DIR / "gmail-reader" / "v1.md").read_text(encoding="utf-8")
    assert "mail/reader.py" in text and PURPOSE in text and "seen in the run" in text


def test_the_same_rules_are_one_version_and_other_rules_a_new_one(tmp_path):
    keep(tmp_path, rec())
    keep(tmp_path, rec())
    assert (T.load("gmail-reader")["version"], len(T.load("gmail-reader")["uses"])) == (1, 1)
    other = json.loads(json.dumps(TPL))
    other["files"][0]["rules"].append({"rule": "min_words", "min": 20, "from": "goal"})
    keep(tmp_path, rec({**other, "base": "gmail-reader"}, plan="Mailbox fetch"))
    got = T.load("gmail-reader")
    assert got["version"] == 2 and got["versions"][0]["template"] == TPL and "base" not in got["versions"][1]["template"]
    assert [x["name"] for x in T.everything()] == ["gmail-reader"], "one that started from another is its next version, whatever the plan calls it"


@pytest.mark.parametrize("r, ok", [(None, True), (rec(), False), (rec(sha={}), True), (rec(blamed={"mail/reader.py": {"wid": "W-2"}}), True)])
def test_nothing_is_kept_for_work_that_did_not_pass(tmp_path, r, ok):
    keep(tmp_path, r, ok)
    assert T.everything() == []


def test_a_template_with_an_email_in_it_is_not_kept(tmp_path):
    t = json.loads(json.dumps(TPL))
    t["files"][0]["rules"].append({"rule": "contains_all", "values": ["someone@realcompany.com"], "from": "goal"})
    run = keep(tmp_path, rec(t))
    assert T.everything() == [] and "not kept" in run.said[0][1] and "someone" not in run.said[0][1]


def test_new_names_and_paths_are_one_more_use(tmp_path):      # D873
    keep(tmp_path, rec())
    other = json.loads(json.dumps(TPL).replace("mail/reader.py", "app/inbox.py").replace("fetch", "read_threads"))
    run = Run(tmp_path, rec({**other, "base": "gmail-reader"}, sha={"app/inbox.py": "b" * 64}))
    run.dir = tmp_path / "j2-2"
    T.keep(run, {"id": "W-7", "name": "Inbox"}, True)
    got = T.load("gmail-reader")
    assert got["version"] == 1 and [u["run"] for u in got["uses"]] == ["j2-1", "j2-2"] and got["versions"][0]["template"] == TPL
    assert "Used 2 times, passed 2" in (tmp_path / "library" / T.DIR / "gmail-reader" / "v1.md").read_text(encoding="utf-8")


def test_adaptation_picks_from_every_template_and_the_plan_gets_only_its_picks(tmp_path):      # D873
    keep(tmp_path, rec({**TPL, "use_when": "Use when a program reads a mailbox."}))
    keep(tmp_path, rec(plan="Country table"))
    run = Run(tmp_path, goal="Sort my post", picks=[{"name": "gmail-reader", "why": "it reads mail"}, {"name": "made-up", "why": "x"}, "junk"])
    said = T.offer(run)
    assert "Use when a program reads a mailbox." in run.asked[0] and "country-table" in run.asked[0], "each is listed, whatever words the goal has"
    assert "defines" not in run.asked[0], "a line for each, not its rules"
    assert '"base": "gmail-reader"' in said and "mail/reader.py" in said and "country-table" not in said
    assert run.said == [("templates_offered", "gmail-reader")]
    assert T.offer(Run(tmp_path, goal="Sort my post")) == "", "none picked, none shown"


def test_an_empty_library_asks_nothing(tmp_path):      # D873
    run = Run(tmp_path, goal="x")
    assert T.offer(run) == "" and run.asked == []


def test_when_to_use_it_is_no_rule_and_is_cleaned(tmp_path):      # D873
    keep(tmp_path, rec())
    keep(tmp_path, rec({**TPL, "use_when": "Use when a program reads a mailbox."}))
    got = T.load("gmail-reader")
    assert got["version"] == 1 and got["use_when"] == "Use when a program reads a mailbox." and "use_when" not in got["versions"][0]["template"]
    keep(tmp_path, rec({**TPL, "use_when": "Ask someone@realcompany.com"}, plan="Other"))
    assert not T.load("other").get("use_when")


def use(tmp, n, ok, sha=None):
    run = Run(tmp, rec({**TPL, "base": "gmail-reader"}, sha=sha if sha is not None else {"mail/reader.py": "a" * 64} if ok else {}))
    run.dir = tmp / f"j2-{n}"
    T.keep(run, {"id": "W-1", "name": "Gmail reader"}, ok)


def test_three_failures_in_a_row_take_it_off_the_list_and_a_pass_brings_it_back(tmp_path):      # D873
    listed = lambda: [r["name"] for r in T.index()]      # noqa: E731
    keep(tmp_path, rec())
    use(tmp_path, 2, False)
    use(tmp_path, 3, False)
    assert listed() == ["gmail-reader"] and (T.index()[0]["used"], T.index()[0]["passed"]) == (3, 1)
    use(tmp_path, 4, False)
    assert listed() == []
    use(tmp_path, 4, True)      # the same workflow, repaired: its last outcome counts
    assert listed() == ["gmail-reader"] and (T.index()[0]["used"], T.index()[0]["passed"]) == (4, 2)


def test_a_failure_that_is_not_the_templates_is_not_counted(tmp_path):      # D873
    keep(tmp_path, rec())
    use(tmp_path, 2, False, sha={"mail/reader.py": "a" * 64})      # its files passed the template; something else failed
    assert len(T.load("gmail-reader")["uses"]) == 1


def test_a_damaged_library_never_stops_a_run(tmp_path, monkeypatch):
    keep(tmp_path, rec())
    p = tmp_path / "library" / T.DIR / "gmail-reader" / "template.json"
    p.write_text("{", encoding="utf-8")
    assert T.offer(Run(tmp_path, goal="Read my Gmail mailbox", picks=[{"name": "gmail-reader"}])) == ""
    monkeypatch.setattr(T, "_offer", lambda run: 1 / 0)
    run = Run(tmp_path, goal="x")
    assert T.offer(run) == "" and "Warning: template library" in run.chat[0]


def test_off_it_reads_and_writes_nothing(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", "0")
    keep(tmp_path, rec())
    assert not (tmp_path / "library").exists() and T.offer(SimpleNamespace()) == ""


def test_the_engine_calls_both(tmp_path):
    from pathlib import Path
    src = (Path(T.__file__).parent / "j2.py").read_text(encoding="utf-8")
    assert "extra=self._real_note() + wf_template_lib.offer(self)" in src and "wf_template_lib.keep(self, w, not (stop or blocked or failed) and built)" in src
