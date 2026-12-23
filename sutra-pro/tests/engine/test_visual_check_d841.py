"""D841 Stage B: a neutral visual check.

The trigger is a fact code sees in the built folder, never the deliverable's name: the folder holds something that opens on a screen (an HTML
file, an image the build's own tests or real run left, a style sheet). Code opens each HTML file in its own browser (render_screen, replaced
here by a fake: no real browser runs in these tests) at 1280px and 360px, and Audit's normal call gets the pictures and code's measurements,
each named by what it measures, as evidence for one more rubric row, V-1. A folder with nothing to look at gets no row and no extra call."""
import os

import pytest

from test_engine_patches import fresh_j2
from test_one_path_d840 import BRIEFS, NAMES, _run

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32      # enough of a PNG for picture_ok (its first bytes)
MECH = {"available": True, "phone": {"width": 360, "overflow_px": 0}, "desktop": {"width": 1280, "overflow_px": 0}, "js_errors": [],
        "design": {"desktop": {"contrast": {"checked": 40, "low_count": 3, "low": ['"Price" 2.10:1 (needs 4.5:1)']},
                               "headings": {"h1": 1, "skipped_levels": 0}, "images_without_alt": [], "images": 2},
                   "phone": {"contrast": {"checked": 40, "low_count": 3, "low": []}, "headings": {"h1": 1, "skipped_levels": 0},
                             "images_without_alt": [], "images": 2,
                             "small_tap_targets": {"min_px": 44, "count": 2, "examples": ['button "Go" 30x30']}}}}
NO_BROWSER = {"available": False, "note": "Chrome not found (set J2_CHROME); no render or script run."}


@pytest.fixture(scope="module")
def j2v(tmp_path_factory):
    base = tmp_path_factory.mktemp("j2-visual")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod:
        yield mod


@pytest.fixture
def renders(j2v, monkeypatch):
    """The fake browser: what it was asked to open, and the measurements it gives (MECH unless a test sets renders.mech)."""
    seen = []

    def fake(html, shot=None):
        seen.append((html, shot))
        mech = getattr(fake, "mech", MECH)
        if shot and mech.get("available"):
            with open(shot, "wb") as f:
                f.write(PNG)
            return dict(mech), shot
        return dict(mech), None
    fake.seen = seen
    monkeypatch.setattr(j2v, "render_screen", fake)
    return fake


@pytest.fixture
def builds(j2v, monkeypatch):
    """A builder that also leaves the files a test names (relative to the output folder) on its first build."""
    extra = {}
    orig = j2v.J2Run._mock_tools

    def tools(self, w, cwd, blocks=False):
        reply = orig(self, w, cwd, blocks)
        for name, data in extra.items():
            p = os.path.join(self._out_dir(), name)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "wb") as f:
                f.write(data)
        return reply
    monkeypatch.setattr(j2v.J2Run, "_mock_tools", tools)
    return extra


@pytest.fixture
def audit_calls(j2v, monkeypatch):
    """Every Audit call's task and images, read where _audit_call makes it."""
    seen = []
    orig = j2v.J2Run.call

    def call(self, fn, reply_format, task, mock, *a, **k):
        if fn == "audit":
            seen.append({"task": task, "images": list(k.get("images") or []), "format": reply_format})
        return orig(self, fn, reply_format, task, mock, *a, **k)
    monkeypatch.setattr(j2v.J2Run, "call", call)
    return seen


def _v1(audit):
    return next((r for r in audit.get("rubric") or [] if r["id"] == "V-1"), None)


def test_an_html_folder_gets_its_pictures_and_measurements_in_audits_call_and_a_v_row(j2v, tmp_path, monkeypatch, renders, builds, audit_calls):
    builds["screen.html"] = b"<!doctype html><html><head><title>x</title></head><body><h1>Hello</h1></body></html>"
    run = _run(j2v, tmp_path, monkeypatch, BRIEFS["plan"], 1, NAMES["plan"])
    assert run.outcome.startswith("Done"), run.outcome
    last = audit_calls[-1]
    rel = [os.path.relpath(p, run.dir).replace(os.sep, "/") for p in last["images"]]
    assert rel and rel[0].startswith("visual/v") and rel[0].endswith("/1.png") and all(os.path.isfile(p) for p in last["images"]), rel
    for named in ("text contrast below 4.5:1 (3:1 for large text) at 1280px: 3 of 40 text elements", "tap targets under 44px at 360px: 2",
                  "picture 1 attached", "rubric item V-1", "images without alt text: 0 of 2", "JavaScript errors: 0"):
        assert named in last["task"], named
    assert '"V-1"' in last["format"] and "V-1" in last["task"]
    a = run.audits[-1]
    assert _v1(a) and _v1(a)["pass"], a["rubric"]
    assert a["visual"]["files"][0]["file"].endswith("/screen.html") and a["visual"]["pictures"]
    assert a["screenshot"] == a["visual"]["pictures"][0]
    assert renders.seen and all("<h1>Hello</h1>" in h for h, _ in renders.seen), "the folder's HTML file, opened in code's browser"
    assert len(renders.seen) <= len(run.audits), "at most once per audit: the html-renders condition reads V-1's render"
    from sutra_app.library.evaluation import ResultEvaluation      # the library model takes the audit's visual key
    assert ResultEvaluation.model_fields["visual"]


def test_a_script_folder_gets_no_visual_row_and_no_extra_call(j2v, tmp_path, monkeypatch, renders, audit_calls):
    run = _run(j2v, tmp_path, monkeypatch, BRIEFS["script"], 2, NAMES["script"])
    assert run.outcome.startswith("Done"), run.outcome
    assert renders.seen == [], "nothing to open"
    assert all(not c["images"] and "V-1" not in c["task"] and '"V-1"' not in c["format"] for c in audit_calls)
    assert all(_v1(a) is None and "visual" not in a and a.get("screenshot") is None for a in run.audits)
    base = _run(j2v, tmp_path / "again", monkeypatch, BRIEFS["script"], 3, NAMES["script"])
    assert [c["fn"] for c in base.call_log] == [c["fn"] for c in run.call_log], "the same calls as any script run"


def test_a_failed_visual_row_leads_to_a_fix_workflow(j2v, tmp_path, monkeypatch, renders, builds):
    builds["screen.html"] = b"<!doctype html><html><head></head><body><p>x</p></body></html>"
    orig, n = j2v.J2Run.call, []

    def call(self, fn, reply_format, task, mock, *a, **k):
        r = orig(self, fn, reply_format, task, mock, *a, **k)
        if fn == "audit" and isinstance(r, dict) and isinstance(r.get("rubric"), list) and not n:
            n.append(1)
            for row in r["rubric"]:
                if row.get("id") == "V-1":
                    row.update(verdict="NEEDS_REVISION", evidence="On the 360px picture the text runs past the right edge")
        return r
    monkeypatch.setattr(j2v.J2Run, "call", call)
    run = _run(j2v, tmp_path, monkeypatch, BRIEFS["plan"], 4, NAMES["plan"])
    first = run.audits[0]
    assert _v1(first) and not _v1(first)["pass"], first["rubric"]
    assert any(x.startswith("rubric V-1 (NEEDS_REVISION)") for x in j2v.workable(first)), j2v.workable(first)
    later = [w for w in run.workflows if w["cycle"] > first["cycle"]]
    assert later, "the normal fix round plans a workflow for the failed row"
    assert run.outcome.startswith("Done"), run.outcome
    assert _v1(run.audits[-1])["pass"]


def test_no_browser_is_a_note_not_a_failure(j2v, tmp_path, monkeypatch, renders, builds, audit_calls):
    renders.mech = NO_BROWSER
    builds["screen.html"] = b"<!doctype html><html><head></head><body><p>x</p></body></html>"
    orig = j2v.J2Run.call

    def call(self, fn, reply_format, task, mock, *a, **k):      # Audit files no V-1 row: code would call it BLOCKED_BY_EVIDENCE
        r = orig(self, fn, reply_format, task, mock, *a, **k)
        if fn == "audit" and isinstance(r, dict) and isinstance(r.get("rubric"), list):
            r["rubric"] = [x for x in r["rubric"] if x.get("id") != "V-1"]
        return r
    monkeypatch.setattr(j2v.J2Run, "call", call)
    run = _run(j2v, tmp_path, monkeypatch, BRIEFS["plan"], 5, NAMES["plan"])
    assert run.outcome.startswith("Done"), run.outcome
    a = run.audits[-1]
    assert "no browser on this computer" in a["visual"]["note"] and not a["visual"]["pictures"]
    assert _v1(a)["pass"] and _v1(a)["verdict"] == "PASS_WITH_WARNING" and "no browser" in _v1(a)["note"]
    assert a["visual"]["files"][0]["note"].startswith("not opened: Chrome not found")
    # the html-renders condition read the same render: it says it could not run, and does not fail
    c6 = next(c for c in a["conditions"] if c["check"] == "html-renders")
    assert c6["met"] and "could not run" in c6["evidence"]


def test_screenshots_a_builds_tests_left_are_used(j2v, tmp_path, monkeypatch, renders, builds, audit_calls):
    builds["shots/main.png"] = PNG
    builds["shots/broken.png"] = b"not a picture"
    run = _run(j2v, tmp_path, monkeypatch, BRIEFS["script"], 6, NAMES["script"])
    assert run.outcome.startswith("Done"), run.outcome
    assert renders.seen == [], "no HTML file: nothing for the browser"
    last = audit_calls[-1]
    rel = [os.path.relpath(p, run.dir).replace(os.sep, "/") for p in last["images"]]
    assert rel == [f"{run._out_rel()}/shots/main.png"], rel
    block = last["task"].split("ON A SCREEN", 1)[1].split("RUBRIC OF THE", 1)[0]
    assert "an image file the build left" in block and "broken.png" not in block, block
    a = run.audits[-1]
    assert _v1(a)["pass"] and a["visual"]["images"] == rel


def test_screen_files_and_measures(j2v, tmp_path):
    for name, data in (("a/index.htm", b"x"), ("b.css", b"x"), ("c.PNG", PNG), ("main.py", b"x"), (".hidden/x.html", b"x"),
                       ("node_modules/y.html", b"x")):
        p = tmp_path / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
    assert j2v.screen_files(str(tmp_path)) == (["a/index.htm"], ["c.PNG"], ["b.css"])
    assert j2v.picture_ok(str(tmp_path / "c.PNG")) and not j2v.picture_ok(str(tmp_path / "b.css"))
    m = j2v.visual_measures(MECH)
    assert "tap targets under 44px at 360px: 2 (button \"Go\" 30x30)" in m and "content wider than the screen at 360px: 0px" in m
    assert j2v.visual_measures(NO_BROWSER) == []
