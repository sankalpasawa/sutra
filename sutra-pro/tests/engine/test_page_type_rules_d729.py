"""D729 (P226), hard-coding audit row 1: a new type of the page form (a game, a web tool) took a copy of website's rules: its necessary
conditions (a nav to every section, a hero with a main action, forms, tel: and wa.me links) and its 7-item design rubric. Run 17f7's
browser_game was judged "no <nav>; no hero". Sutra is the harness: the model writes a new type's rubric and picks its checks from the
ones the form offers; the page form has its own neutral parts; website keeps its own rules as its own data."""
from test_engine_patches import fresh_j2


def test_a_new_page_type_carries_the_rubric_and_checks_the_model_wrote(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        t, r = j2.j2_types, j2.j2_realization
        spec = {"label": "Browser game", "form": "page", "rubric": ["The game is easy to learn in a minute", "Controls answer at once"],
                "checks": ["N1", "N2"]}
        assert not r.deliverable_faults({"deliverables": [{"type": "browser_game", "why": "a game", "new": spec}], "named": True,
                                         "alternatives": [], "sends": [], "needs_real_data": False}, r.type_list(), workflows=False)
        t.create("browser_game", spec["label"], None, form="page", rules=spec)
        game = j2.output_def("browser_game")
        assert game["rubric"][:2] == (("Q-1", "The game is easy to learn in a minute"), ("Q-2", "Controls answer at once"))
        assert [i for i, _ in game["rubric"][2:]] == ["U-1"]      # D754: the quality item after the model's own
        assert [c["id"] for c in j2.load_conditions(game["conditions"])] == ["N1", "N2"]      # no nav and hero rule (N8)
        assert "business" not in open(j2.os.path.join(j2.os.path.dirname(t.__file__), "templates/page/intake.md")).read()


def test_the_model_is_asked_again_without_its_rubric_or_checks(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        r = j2.j2_realization
        faults = r.deliverable_faults({"deliverables": [{"type": "browser_game", "why": "a game", "new": {"label": "Browser game", "form": "page"}}],
                                       "named": True, "alternatives": [], "sends": [], "needs_real_data": False}, r.type_list(), workflows=False)
        assert any("it needs its rubric" in f for f in faults) and any("it needs its checks" in f for f in faults)
        assert "picks its checks from CHECKS: N1:" in r.types_text([])      # the model is shown what it may pick


def test_website_keeps_its_own_rules(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        site = j2.output_def("website")
        assert [i for i, _ in site["rubric"]] == [f"R-{n}" for n in range(1, 8)] + ["U-1"]      # D754: every rubric ends with U-1
        assert "N8" in [c["id"] for c in j2.load_conditions(site["conditions"])]
        assert site["measures"] == {"contrast": "R-2", "headings": "R-3", "tap_targets": "R-6", "alt_text": "R-7"}      # its own data


def test_measurements_are_named_by_what_was_measured_not_by_a_rubric_id(tmp_path):
    """Audit rows 3 and 4: code measured contrast, headings, tap targets and alt text and filed them under R-2, R-3, R-6, R-7, website's
    ids, for every page type. Now they are named by measurement; only a rubric item that names a measurement is held to it."""
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        frame = {"contrast": {"low_count": 1, "low": ["grey on white"]}, "headings": {"h1": 2, "skipped_levels": 0},
                 "images_without_alt": ["a.png"], "small_tap_targets": {"count": 1, "min_px": 44, "examples": ["#go"]}}
        got = j2.j2_check.design_problems({"design": {"phone": frame, "desktop": frame}})
        assert set(got) == {"contrast", "headings", "tap_targets", "alt_text"}
        spec = {"rubric": ["The game is easy to learn in a minute"], "checks": ["N1"]}
        j2.j2_types.create("browser_game", "Browser game", None, form="page", rules=spec)
        assert j2.output_def("browser_game")["measures"] == {}      # a model-written rubric: measurements are evidence, not verdicts
        src = open(j2.__file__, encoding="utf-8").read()
        assert '"R-1".."R-7"' not in src and "Judge R-1 to R-5" not in src      # Audit is asked for the type's own ids
