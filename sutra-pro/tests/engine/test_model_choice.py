from sutra_app.engine import model_choice as mc
from sutra_app.connectors.model_catalog import claude_options

KEYS = {"check", "check_from", "model", "effort", "backup", "template", "skills", "reason"}

def test_the_four_boxes():
    assert mc.how("operate", "code", "settings are given", ["file-exists", "test-passed"], False) == {
        "check": "code", "check_from": "adaptation", "model": "haiku", "effort": "low", "backup": "sonnet",
        "template": "none", "skills": [], "reason": "settings are given"}
    h = mc.how("operate", "judge", "Audit reads it", ["file-exists"], False)
    assert (h["model"], h["effort"], h["backup"]) == ("sonnet", "medium", "opus")
    for zone in ("analyze", "experiment", "stabilize"):
        h = mc.how(zone, "code", "r", ["test-passed"], False)
        assert (h["model"], h["effort"], h["backup"]) == ("sonnet", "high", "opus")
        h = mc.how(zone, "judge", "r", [], False)
        assert (h["model"], h["effort"], h["backup"]) == ("opus", "high", "fable") and set(h) == KEYS

def test_haiku_with_tools_runs_at_medium_and_others_keep_their_effort():
    assert mc.how("operate", "code", "r", ["test-passed"], True)["effort"] == "medium"
    assert mc.how("analyze", "code", "r", ["test-passed"], True)["effort"] == "high"

def test_no_zone_means_no_how():
    assert mc.how(None, "code", "r", ["test-passed"], False) is None
    assert mc.how("weird", "judge", "r", [], False) is None

def test_a_check_that_is_not_stated_is_read_from_the_checks_with_a_code_made_reason():
    h = mc.how("operate", None, None, ["file-exists", "test-passed"], False)
    assert (h["check"], h["check_from"]) == ("code", "checks") and h["reason"]
    assert mc.how("operate", "", "", ["file-exists", "facts-present"], False)["check"] == "judge"
    assert mc.how("analyze", None, None, ["behavior"], False)["check"] == "code"

def test_check_problem():
    assert mc.check_problem(None, []) is None and mc.check_problem("", []) is None
    assert mc.check_problem("judge", ["test-passed"]) is None
    assert mc.check_problem("code", ["test-passed"]) is None and mc.check_problem("code", ["behavior"]) is None
    assert 'check "code" needs a test check' in mc.check_problem("code", ["file-exists", "facts-present"])
    assert 'is not "code" or "judge"' in mc.check_problem("maybe", [])

def test_pick_moves_to_the_backup_after_two_failed_check_runs():
    h = mc.how("operate", "code", "r", ["test-passed"], False)
    assert mc.pick(h, 0) == mc.pick(h, 1) == {"provider": "claude", "model": "haiku", "effort": "low"}
    assert mc.pick(h, 2) == {"provider": "claude", "model": "sonnet", "effort": "low"}
    assert mc.pick(None, 0) is None and mc.pick({}, 0) is None

def test_every_model_of_the_table_is_one_the_claude_catalog_accepts():
    known = {o.slug for o in claude_options()}
    for row in mc.load()["table"].values():
        for box in row.values():
            assert {box["model"], box["backup"]} <= known
