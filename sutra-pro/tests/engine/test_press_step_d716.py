"""D716 (P217, R-70): behaviour steps can press a key on the page. Lantern Drift's checks needed Space, the arrows, P and M; the steps had no
key press, so the planner wrote its own headless-Chrome script, which can't start in the builder's sandbox, and the checks were never built."""
import pytest

from sutra_app.engine import j2_check


def test_press_takes_one_key_by_its_name():
    assert j2_check.parse_step("press Space") == {"verb": "press", "sel": None, "arg": "Space"}
    assert j2_check.parse_step("press ArrowLeft")["arg"] == "ArrowLeft"
    assert j2_check.parse_step("press F1")["arg"] == "F1"
    for bad in ("press", "press Space Enter", "press <script>"):
        with pytest.raises(ValueError):
            j2_check.parse_step(bad)


def test_a_press_is_an_action_the_judge_names():
    steps = ["press p", "expect-visible #paused"]
    ops, _, _ = j2_check.compile_steps(steps)
    assert {"do": "press", "key": "p"} in ops
    r = j2_check.judge_steps(steps, [{"v": True}, {"v": False}])
    assert r["pass"] is False and "after pressing p" in r["evidence"]


PAGE = """<!doctype html><html><body><p id="state">start</p><script>
document.addEventListener('keydown', e => { if (e.code === 'Space') document.getElementById('state').textContent = 'playing';
  if (e.key === 'p') document.getElementById('state').textContent = 'paused'; });
</script></body></html>"""


def test_keys_pressed_in_a_real_browser():
    r = j2_check.run_steps(["press Space", "expect-text #state playing", "press p", "expect-text #state paused"],
                           lambda ops: j2_check.behavior(PAGE, ops))
    if r.get("pass") is None:
        pytest.skip(f"no browser here: {r.get('evidence')}")
    assert r["pass"] is True, r
