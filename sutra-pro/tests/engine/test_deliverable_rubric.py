"""D785 Stage A: a per-deliverable rubric (the idea of D729, for any output).

In the call where Adaptation names the deliverable (after the charter) it also writes 1 to 9 quality points for THIS deliverable. Code saves them
as Q-1..Q-n in deliverables.json, adds them to the generic rubric (before the quality item U-1, which stays), and Audit judges them by id like any
rubric row. Missing or malformed points are sent back once with the other faults of that reply; then the run goes on with the generic rubric alone
and one warning. A follow-up (rehydrate) restores them."""
import json
import os

import pytest

from test_engine_patches import fresh_j2
from test_one_path_d780 import BRIEFS, NAMES, _run

GOOD = ["Every number in the deliverable carries its unit or says what it counts",
        "Each part of the deliverable says plainly what it is for, in words its audience uses"]
WARNING = "no usable quality points"


@pytest.fixture(scope="module")
def j2q(tmp_path_factory):
    base = tmp_path_factory.mktemp("j2-quality")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod:
        yield mod


def _saved(run):
    with open(os.path.join(run.dir, "deliverables.json"), encoding="utf-8") as f:
        return json.load(f)


def _choices(run):
    """Adaptation's replies to the deliverable call (TYPE_FMT carries "quality")."""
    return [c for c in run.call_log if c["fn"] == "adaptation" and isinstance(c.get("reply"), dict) and "quality" in c["reply"]]


def _go(run):
    """The plan brief, with the mock team's scripted question answered as the Requester would (test_one_path_d780._run)."""
    run.post("user", BRIEFS["plan"])
    run._run()
    for _ in range(6):
        if not str(run.outcome or "").startswith("Paused"):
            break
        run.post("user", "Option 2")
        run._run()


def _warnings(run):
    return [m for m in run.chat if m.get("who") == "system" and WARNING in str(m.get("text"))]


@pytest.mark.parametrize("kind", sorted(BRIEFS))
def test_the_offline_run_saves_q_points_and_audit_judges_each_by_id(j2q, tmp_path, monkeypatch, kind):
    run = _run(j2q, tmp_path, monkeypatch, BRIEFS[kind], sorted(BRIEFS).index(kind), NAMES[kind])
    assert run.outcome.startswith("Done"), run.outcome
    rows = _saved(run)["rubric"]
    assert rows == [{"id": f"Q-{i}", "text": t} for i, t in enumerate(GOOD, 1)], rows
    ids = [i for i, _ in run.out["rubric"]]
    assert ids[:6] == [i for i, _ in j2q.j2_types.GENERIC_RUBRIC] and ids[6:8] == ["Q-1", "Q-2"] and ids[-1] == j2q.j2_types.QUALITY_ID, ids
    audited = {r["id"]: r for r in run.audits[-1]["rubric"]}
    assert {"Q-1", "Q-2", "U-1", "A-1"} <= set(audited) and all(audited[q]["pass"] for q in ("Q-1", "Q-2")), audited
    assert len(_choices(run)) == 1 and not _warnings(run), "valid points: one call, no warning"


BAD = {
    "none": [],
    "ten": [f"Quality point number {i} holds" for i in range(10)],
    "done_when_item": None,      # filled from the charter: a point equal to its first done-when item
    "not_a_string": [GOOD[0], 7],
    "twice": [GOOD[0], GOOD[0].upper() + "."],
    "too_long": ["x" * 301],
}


@pytest.mark.parametrize("bad", sorted(BAD))
def test_malformed_points_are_asked_once_more_then_the_run_goes_on_with_the_generic_rubric(j2q, tmp_path, monkeypatch, bad):
    def quality(n):
        if BAD[bad] is None:
            return [str(run.goal["done_when"][0]).upper()]
        return BAD[bad]
    run = j2q.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-120000-0001")
    os.makedirs(run.dir, exist_ok=True)
    run.mock_quality = quality
    monkeypatch.setattr(j2q.llm, "tools_on", lambda: True)
    run.mock_deliverables = [{"type": NAMES["plan"][0], "new": {"label": NAMES["plan"][1], "recommended_practice": False}}]
    _go(run)
    assert run.outcome.startswith("Done"), run.outcome      # never blocks a run
    assert len(_choices(run)) == 2, "asked once more, not again"
    assert len(_warnings(run)) == 1, [m["text"] for m in run.chat if m.get("who") == "system"]
    assert "rubric" not in _saved(run)
    ids = [i for i, _ in run.out["rubric"]]
    assert not any(i.startswith("Q-") for i in ids) and ids[-1] == "U-1", ids
    assert not any(r["id"].startswith("Q-") for r in run.audits[-1]["rubric"])


def test_a_revision_with_good_points_is_kept(j2q, tmp_path, monkeypatch):
    run = j2q.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-120000-0002")
    os.makedirs(run.dir, exist_ok=True)
    run.mock_quality = lambda n: [] if n == 0 else GOOD[:1]
    monkeypatch.setattr(j2q.llm, "tools_on", lambda: True)
    run.mock_deliverables = [{"type": NAMES["plan"][0], "new": {"label": NAMES["plan"][1], "recommended_practice": False}}]
    _go(run)
    assert run.outcome.startswith("Done"), run.outcome
    assert len(_choices(run)) == 2 and not _warnings(run)
    assert _saved(run)["rubric"] == [{"id": "Q-1", "text": GOOD[0]}]


def test_quality_points_shape(j2q):
    qp = j2q.j2_realization.quality_points
    assert qp({"quality": GOOD}, ["Something else"]) == (GOOD, [])
    for bad in ([], None, "a point", [GOOD[0]] * 1 + [""], ["p"] * 10):
        pts, faults = qp({"quality": bad})
        assert pts == [] and faults, bad
    assert qp({"quality": ["The menu, with prices!"]}, ["the menu with prices"])[1] == [
        "quality point 1: it repeats done-when item 1, which is checked already"]


def test_a_follow_up_restores_the_points(j2q, tmp_path, monkeypatch):
    run = _run(j2q, tmp_path, monkeypatch, BRIEFS["plan"], 3, NAMES["plan"])
    assert run.outcome.startswith("Done") and _saved(run)["rubric"]
    j2q.j2_types.forget()      # another process: nothing declared
    j2q._data_type.cache_clear()
    follow = j2q.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-130000-0001")
    os.makedirs(follow.dir, exist_ok=True)
    follow.rehydrate(run.dir)
    assert [i for i, _ in follow.out["rubric"]][6:8] == ["Q-1", "Q-2"], follow.out["rubric"]
    assert dict(follow.out["rubric"])["Q-1"] == GOOD[0]
    # the same process, the name declared again without them (another run, a test's forget and redeclare): restored too
    j2q.j2_types.declare(NAMES["plan"][0], NAMES["plan"][1])
    j2q._data_type.cache_clear()
    again = j2q.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-130000-0002")
    os.makedirs(again.dir, exist_ok=True)
    again.rehydrate(run.dir)
    assert dict(again.out["rubric"]).get("Q-2") == GOOD[1]
    # the follow-up's own deliverables.json keeps them (Adaptation's step before it plans the change writes the file again)
    assert again._choose_output() is True
    assert _saved(again)["rubric"] == [{"id": f"Q-{i}", "text": t} for i, t in enumerate(GOOD, 1)]
