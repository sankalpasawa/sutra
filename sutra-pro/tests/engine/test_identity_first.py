"""P146 (D625): nothing is planned before the charter. Identity writes a type-neutral charter (what is delivered, the documents
and the sends); Adaptation, after it, chooses the type in one call with no judge, and gives every done-when item its check."""
import json
import os
from pathlib import Path

from test_engine_patches import FT, j2ft  # noqa: F401


def fresh(j2ft, tmp_path, request, n=1):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261210-120000-000{n}")
    os.makedirs(run.dir, exist_ok=True)
    return run


def watch(j2ft, monkeypatch, run):
    """Every model call of the run, in order: (function, a short tag of what was asked), and every plan_goal call."""
    seen = []
    call = run.call

    def counted(fn, fmt, task, *a, **k):
        seen.append((fn, "goal" if '"goal":' in fmt else "type" if '"deliverables"' in fmt else
                     "checks" if '"item_checks"' in fmt and '"goal":' not in fmt else "other", fmt, task))
        return call(fn, fmt, task, *a, **k)
    monkeypatch.setattr(run, "call", counted)
    plan_goal = j2ft.j2_realization.plan_goal

    def planned(goal, *a, **k):
        seen.append(("plan_goal", "brief" if goal.get("brief") else "charter", None, None))
        return plan_goal(goal, *a, **k)
    monkeypatch.setattr(j2ft.j2_realization, "plan_goal", planned)
    return seen


BRIEF = ("A one-page site for Rosa's Bakery in Pune: the menu with prices, opening hours 8am to 6pm, and a contact form. "
         "It must work well on phones and feel warm.")


def go(run, text):
    run.post("user", text)
    run._run()


def test_no_planner_before_the_charter_and_the_type_comes_after_it(j2ft, tmp_path, monkeypatch):
    """The one thing that must not break: brief -> Identity's charter -> Adaptation's choice -> its checks -> its proposal,
    with no plan_goal and no Adaptation call before goal.json exists."""
    run = fresh(j2ft, tmp_path, "")
    seen = watch(j2ft, monkeypatch, run)
    go(run, BRIEF)
    assert run.goal and run.stamped, run.outcome
    first_goal = next(i for i, s in enumerate(seen) if s[1] == "goal")
    before = seen[:first_goal + 1]
    assert [s for s in before if s[0] != "identity"] == [], "nothing but Identity before the charter"
    assert not any(s[0] == "plan_goal" and s[1] == "brief" for s in seen), "no planner reads the brief"
    # Identity's open charter: WHAT only
    fmt, task = seen[first_goal][2], seen[first_goal][3]
    assert '"item_checks"' not in fmt and '"item_kinds"' not in fmt
    assert '"documents"' in fmt and '"sends"' in fmt
    assert j2ft.OPEN_INTAKE in task and "visitor_needs" not in fmt
    # Adaptation chose the type after the charter, then the checks, then planned
    kinds = [s[1] for s in seen[first_goal + 1:] if s[0] == "adaptation"]
    assert kinds[:2] == ["type", "checks"], kinds
    assert run.output == j2ft.j2_types.page_type() and run.__dict__.get("type_by_adaptation")
    assert all(c in run.goal["item_checks"] for c in run.goal["done_when"])
    d = json.loads((tmp_path / "runs" / "j2-20261210-120000-0001" / "deliverables.json").read_text())
    assert d["after_charter"] is True and d["deliverables"] == [run.output]
    assert d["plan"]["documents"] == [] and d["plan"]["sends"] == []
    # and the run goes on as before: Adaptation proposes, and it ends where the same brief with the type pinned ends
    assert run.a_pos, run.outcome
    twin = fresh(j2ft, tmp_path, "", 9)
    twin.set_output(run.output)
    go(twin, BRIEF)
    assert (run.outcome, [w.get("name") for w in run.a_pos]) == (twin.outcome, [w.get("name") for w in twin.a_pos])


def test_identity_records_the_documents_and_the_sends(j2ft, tmp_path, monkeypatch):
    run = fresh(j2ft, tmp_path, "", 2)
    run.mock_documents = [{"file": "summary.md", "why": "the brief asks for it"}]
    run.mock_sends = ["send_email", "post_to_twitter"]
    monkeypatch.setattr(j2ft.llm, "tools_on", lambda: True)
    go(run, "A one-page site for Rosa's Bakery in Pune with the menu with prices and opening hours, a summary.md of the plan, "
            "and email me the summary when it is done.")
    assert run.run_documents == [{"file": "summary.md", "why": "the brief asks for it"}]
    assert run.plan_sends == ["send_email"]
    assert run.stages == [run.output, "send_email"]      # a send is a short stage after the product
    d = json.loads((tmp_path / "runs" / "j2-20261210-120000-0002" / "deliverables.json").read_text())
    assert d["plan"]["documents"] == run.run_documents and d["plan"]["sends"] == ["send_email"]


def test_an_unclear_deliverable_is_asked_after_the_charter_and_the_pick_is_built(j2ft, tmp_path, monkeypatch):
    """P81 (D503), now after the charter: Adaptation says the charter does not name what is delivered; Identity asks once."""
    page = j2ft.j2_types.page_type()
    run = fresh(j2ft, tmp_path, "", 3)
    replies = []
    call = run.call

    def scripted(fn, fmt, task, mock, *a, **k):
        if fn == "adaptation" and '"deliverables"' in fmt:
            replies.append(task)
            return {"say": "x", "deliverables": [{"type": page, "why": "a page shows the line", "new": None}], "named": False,
                    "alternatives": [FT, "no_such_type"]}
        return call(fn, fmt, task, mock, *a, **k)
    monkeypatch.setattr(run, "call", scripted)
    go(run, "Something for Rosa's clinic waiting line in Pune: show the waiting time, the opening hours 9am to 5pm and the "
            "phone number 020 1234 5678.")
    assert run.goal and run.paused and run.paused["kind"] == "deliverable", run.outcome
    q = run.paused["questions"][0]
    assert q["options"] == [f"{j2ft.j2_types.info(page)['label']} ({page})", f"{j2ft.j2_types.info(FT)['label']} ({FT})"]
    go(run, "Option 2")
    assert run.output == FT and len(replies) == 1      # the choice asked about, not a second call
    fact = f"The run delivers the {j2ft.j2_types.info(FT)['label']} ({FT}): the Requester chose it"
    assert any(isinstance(f, dict) and f.get("fact") == fact for f in run.goal["facts"])


def test_a_start_page_type_keeps_its_typed_charter(j2ft, tmp_path, monkeypatch):
    """A type chosen before the first message: Identity's charter is the type's, with its item checks, as before."""
    run = fresh(j2ft, tmp_path, "", 4)
    run.set_output(j2ft.j2_types.page_type())
    seen = watch(j2ft, monkeypatch, run)
    go(run, BRIEF)
    assert run.a_pos, run.outcome
    first_goal = next(s for s in seen if s[1] == "goal")
    assert '"item_checks"' in first_goal[2] and j2ft.OPEN_INTAKE not in first_goal[3]
    assert not any(s[0] == "adaptation" and s[1] in ("type", "checks") for s in seen)
    assert not run.__dict__.get("type_by_adaptation")


def test_checks_refused_twice_ask_the_requester(j2ft, tmp_path, monkeypatch):
    run = fresh(j2ft, tmp_path, "", 5)
    call = run.call

    def scripted(fn, fmt, task, mock, *a, **k):
        if fn == "adaptation" and '"item_checks"' in fmt and '"goal":' not in fmt:
            return {"say": "x", "item_checks": [{"type": "no-such-check"}]}
        return call(fn, fmt, task, mock, *a, **k)
    monkeypatch.setattr(run, "call", scripted)
    go(run, BRIEF)
    assert run.paused and run.paused["kind"] == "info", run.outcome
    assert any("could not give a runnable check" in m["text"] for m in run.chat), [(m["who"], m["text"][:90]) for m in run.chat[-4:]]
    assert not run.workflows


# ---- review round 1 (D625): the charter that is recorded again, the checks Adaptation gives, the P81 record
def scripted_checks(run, monkeypatch, replies, identity=None):
    """Adaptation's check replies in order (then the mock's); identity(fmt, task, reply) may edit Identity's charter replies."""
    call, n, seen = run.call, [0], []

    def scripted(fn, fmt, task, mock, *a, **k):
        seen.append((fn, fmt, task))
        if fn == "adaptation" and '"item_checks"' in fmt and '"goal":' not in fmt and n[0] < len(replies):
            n[0] += 1
            return replies[n[0] - 1]
        r = call(fn, fmt, task, mock, *a, **k)
        if fn == "identity" and '"goal":' in fmt and identity:
            identity(fmt, task, r)
        return r
    monkeypatch.setattr(run, "call", scripted)
    return seen


def test_a_send_taken_back_after_the_choice_is_no_stage_and_the_record_says_so(j2ft, tmp_path, monkeypatch):
    """F2: the checks are refused twice, the Requester answers, Identity records the charter again without the email."""
    run = fresh(j2ft, tmp_path, "", 6)
    run.mock_documents, run.mock_sends = [{"file": "summary.md", "why": "the brief asks for it"}], ["send_email"]
    bad = {"say": "x", "item_checks": [{"item": 1, "type": "no-such-check"}]}
    charters = []

    def identity(fmt, task, r):
        charters.append(task)
        if len(charters) > 1:
            r["sends"] = []
    scripted_checks(run, monkeypatch, [bad, bad], identity)
    go(run, BRIEF + " Write summary.md and email it to me.")
    assert run.paused and run.paused["kind"] == "info" and run.stages == [run.output, "send_email"], (run.outcome, run.stages)
    go(run, "Checks: look for the menu, the hours and the form. And don't email me after all.")
    assert run.plan_sends == [] and "send_email" not in run.stages, run.stages
    d = json.loads((tmp_path / "runs" / "j2-20261210-120000-0006" / "deliverables.json").read_text())
    assert d["plan"]["sends"] == [] and d["plan"]["documents"] == run.run_documents
    assert j2ft.OPEN_INTAKE in charters[-1] and "visitor_needs" not in charters[-1]      # F7: still the open charter


def test_checks_identity_writes_into_an_open_charter_are_not_kept(j2ft, tmp_path, monkeypatch):
    """F3: Identity's charter carries item checks anyway: they are dropped, and Adaptation gives the checks."""
    run = fresh(j2ft, tmp_path, "", 7)

    def identity(fmt, task, r):
        if isinstance(r.get("goal"), dict):
            r["goal"]["item_checks"] = {c: {"type": "no-such-check"} for c in r["goal"].get("done_when") or []}
    seen = scripted_checks(run, monkeypatch, [], identity)
    go(run, BRIEF)
    assert any(fn == "adaptation" and '"item_checks"' in f and '"goal":' not in f for fn, f, _ in seen)
    assert all(run._check_ok(c, run.goal["item_checks"].get(c)) for c in run.goal["done_when"])


def test_a_page_is_never_offered_a_real_run_check(j2ft, tmp_path, monkeypatch):
    """F4: real-run only for a form whose builds can be run."""
    run = fresh(j2ft, tmp_path, "", 8)
    seen = scripted_checks(run, monkeypatch, [{"say": "x", "item_checks": [{"item": i, "type": "real-run"} for i in (1, 2, 3, 4, 5, 6)]}])
    go(run, BRIEF)
    fmt = next(f for fn, f, _ in seen if fn == "adaptation" and '"item_checks"' in f)
    assert '"real-run"' not in fmt and "real-run" not in run._open_check_types()
    assert not [k for k in run.goal["item_checks"].values() if k.get("type") == "real-run"]


def test_the_retry_asks_only_for_the_refused_items_and_keeps_the_rest(j2ft, tmp_path, monkeypatch):
    """F6: the first reply is right but for item 2; the second gives item 2 alone; every item ends with its check."""
    run = fresh(j2ft, tmp_path, "", 10)
    ok = run_ok = {"type": "file-exists", "target": "index.html", "expect": True}
    first = {"say": "x", "item_checks": [{"item": 1, **ok}, {"item": 2, "type": "facts-present", "target": ""}]
             + [{"item": i, **run_ok} for i in range(3, 12)]}
    second = {"say": "x", "item_checks": [{"item": 2, **ok}]}
    seen = scripted_checks(run, monkeypatch, [first, second])
    go(run, BRIEF)
    asks = [t for fn, f, t in seen if fn == "adaptation" and '"item_checks"' in f and '"goal":' not in f]
    assert len(asks) == 2 and "\n2. " in asks[1] and "\n1. " not in asks[1] and "REFUSED" in asks[1]
    assert not run._checks_missing() and run.a_pos, run.outcome


def test_the_p81_pick_is_what_the_record_names(j2ft, tmp_path, monkeypatch):
    """F9: deliverables.json's rows name the Requester's pick; Adaptation's suggestion is kept apart; Adaptation made it."""
    page = j2ft.j2_types.page_type()
    run = fresh(j2ft, tmp_path, "", 11)
    call = run.call

    def scripted(fn, fmt, task, mock, *a, **k):
        if fn == "adaptation" and '"deliverables"' in fmt:
            return {"say": "x", "deliverables": [{"type": page, "why": "a page", "new": None}], "named": False, "alternatives": [FT]}
        return call(fn, fmt, task, mock, *a, **k)
    monkeypatch.setattr(run, "call", scripted)
    go(run, "Something for Rosa's clinic waiting line in Pune: show the waiting time, the opening hours 9am to 5pm and the "
            "phone number 020 1234 5678.")
    go(run, "Option 2")
    d = json.loads((Path(run.dir) / "deliverables.json").read_text())
    assert d["deliverables"] == [FT] and [x["type"] for x in d["plan"]["deliverables"]] == [FT]
    assert [x["type"] for x in d["suggested"]] == [page]
    tree = j2ft.j2_artifacts.deliverable_items(d)
    assert [x["type"] for x in tree] == [FT]
