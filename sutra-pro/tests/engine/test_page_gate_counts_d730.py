"""D730 (P227), hard-coding audit rows 5 and 6: code rewrote any page's no-JS-errors item into website's words ("no horizontal
overflow at 360px and 1280px, and every in-page link points to an existing section") and its render check counted overflow, links
and forms for every page. A fixed 800px game canvas "overflowed" at 360px. Now the gate's words are the type's own (website keeps
GATE_TEXT as data), and the render check counts only the checks the type picked, JS errors always."""
from test_engine_patches import fresh_j2

MECH = {"available": True, "phone": {"width": 360, "overflow_px": 440}, "desktop": {"width": 1280, "overflow_px": 0},
        "js_errors": [], "broken_in_page_links": ["nowhere"], "form_results": []}


def run_of(j2, tmp_path, kind):
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-120000-7f3a")
    run._apply_output(kind)
    return run


def test_a_game_is_held_to_its_own_checks_not_websites(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        j2.j2_types.create("browser_game", "Browser game", None, form="page",
                           rules={"rubric": ["Controls answer at once"], "checks": ["N1", "N2"]})
        run = run_of(j2, tmp_path, "browser_game")
        assert run._render_counts() == ["no-js-errors"]
        assert run._gate() == "No JavaScript errors on load."      # the words of the check it counts, not website's
        assert j2.j2_check.problems({**MECH, "counts": run._render_counts()}) == []      # the 800px canvas is not an overflow
        assert j2.j2_check.problems({**MECH, "counts": run._render_counts(), "js_errors": ["x is undefined"]}) == ["JS error: x is undefined"]


def test_website_keeps_its_gate_and_counts_all(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run = run_of(j2, tmp_path, "website")
        assert run._gate() == j2.GATE_TEXT
        assert run._render_counts() == list(j2.j2_check.RENDER_CHECKS)
        assert j2.j2_check.problems({**MECH, "counts": run._render_counts()}) == ["phone overflow 440px", "broken link #nowhere"]
        assert j2.j2_check.problems(MECH) == ["phone overflow 440px", "broken link #nowhere"]      # an audit saved before D730


def test_websites_planning_rules_are_its_own_data(tmp_path):
    """D731 (P228), audit row 7: the planner's atom rules told every page type to add website's rubric checks (R-1 to R-6:
    tap-targets on every section, links-resolve for navigation). That sentence is now website's plan_rules."""
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        assert "R-6" not in j2.J2Run.ATOM_RULES and "R-5" not in j2.J2Run.ATOM_RULES
        assert "(R-6)" in run_of(j2, tmp_path, "website").ATOM_RULES
        j2.j2_types.create("browser_game", "Browser game", None, form="page",
                           rules={"rubric": ["Controls answer at once"], "checks": ["N1", "N2"]})
        assert "R-6" not in run_of(j2, tmp_path, "browser_game").ATOM_RULES


def test_no_gate_for_an_output_that_is_not_a_page(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        j2.j2_types.create("field_guide", "Field guide", None, form="agent")
        assert run_of(j2, tmp_path, "field_guide")._gate() is None
