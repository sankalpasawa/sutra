"""D722 (P221), from Gate Keeper run j2-20261216-135511-17f7: Audit read the code and passed most items, but code's own item checks blocked
11 of 20, and the owner played the game and it worked.
R-77: the browser checks opened index.html alone in a temporary folder, so game.js and style.css never loaded (keys did nothing, the
buttons measured 21px tall); and headless Chrome under a virtual-time budget ran one animation frame, so labels a page updates in
requestAnimationFrame never changed.
R-78: a text count looked only in the page's markup; the item named code that lives in game.js, and the check had no way to say so."""
import pytest

from sutra_app.engine import j2, j2_check

PAGE = """<!doctype html><html><head><link rel="stylesheet" href="style.css"><script src="game.js" defer></script></head>
<body><p id="state" class="idle">idle</p><button id="go">Go</button></body></html>"""
GAME = """var want = null;
document.addEventListener('keydown', function (e) { if (e.key === '2') want = 'green'; });
(function frame() { if (want) { var p = document.getElementById('state'); p.textContent = want; p.className = want; }
  requestAnimationFrame(frame); })();
var POINTS_PER_PASS = 10; function score(s) { return s + POINTS_PER_PASS; }
"""


@pytest.fixture
def site(tmp_path):
    d = tmp_path / "site"
    d.mkdir()
    (d / "index.html").write_text(PAGE)
    (d / "game.js").write_text(GAME)
    (d / "style.css").write_text("#go { display: block; width: 60px; height: 60px; }")
    return d


def browser_or_skip(r):
    if r.get("pass") is None:
        pytest.skip(f"no browser here: {r.get('evidence')}")
    return r


def test_a_key_step_runs_the_pages_own_script_and_its_animation_frames(site):
    r = browser_or_skip(j2.run_check({"type": "behavior-steps", "target": ["press 2", "expect-class #state green"]}, str(site), PAGE))
    assert r["pass"] is True, r


def test_tap_targets_are_measured_with_the_pages_own_styles(site):
    r = browser_or_skip(j2.run_check({"type": "tap-targets", "target": "#go", "expect": 44}, str(site), PAGE))
    assert r["pass"] is True, r


def test_the_base_is_added_only_for_a_page_that_loads_its_own_files():
    assert j2.OWN_FILES.search(PAGE)
    assert not j2.OWN_FILES.search('<a href="#top">Top</a><img src="https://example.com/a.png"><a href="mailto:x@y.z">x</a>')


def test_the_driver_runs_animation_frames_on_a_timer():
    shimmed = j2_check.with_raf_shim("<html><head></head><body></body></html>")
    assert shimmed.startswith("<html><head><script>window.requestAnimationFrame=")


def test_a_text_count_may_name_the_file_it_counts_in(site):
    r = j2.run_check({"type": "grep-count", "target": "POINTS_PER_PASS", "file": "game.js", "expect": 2}, str(site), PAGE)
    assert r["pass"] is True and "in the markup" not in r["evidence"], r
    r = j2.run_check({"type": "grep-count", "target": "POINTS_PER_PASS", "expect": 0, "markup": True}, str(site), PAGE)
    assert r["pass"] is True and "in the markup" in r["evidence"]      # the page's own markup, when the check says so (P224, D727)
    assert "file (optional): the file to count in" in j2.TARGET_NEEDS["grep-count"]
