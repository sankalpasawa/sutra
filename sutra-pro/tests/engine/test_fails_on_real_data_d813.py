"""D813 (P294, R-147; the owner's choice, 22 Dec): Audit can say a run on the real data will fail; code then sends the fix back instead
of starting the dry run. pulse-slack-32: Audit said v22 would not fix the real case (A-27, 16:50); the 36-minute dry run started anyway
and failed the same way. Made-up program and key file, stand-in sandbox; no network, no model."""
from test_engine_patches import inbox_run, j2ft  # noqa: F401  (fixtures used by name)
from test_real_data_dry_run import READER, world, write  # noqa: F401  (fixture and helpers)


def test_audits_word_for_this_build_sends_the_fix_back_and_no_dry_run_starts(world, j2ft, monkeypatch):
    run, w, folder, _ = world
    write(run, READER)
    ran, back = [], []
    monkeypatch.setattr(run, "_dry_run_once", lambda *a, **k: ran.append(a) or True)
    monkeypatch.setattr(run, "_real_run_back", lambda w, detail: back.append(detail) or True)
    run._real_data_gate([], [{"item": 3, "needs_real_data": True, "fails_on_real_data": "it still skips threads with a password"},
                             {"item": 4, "fails_on_real_data": "  "}, {"item": 5, "fails_on_real_data": None}])
    assert run.__dict__["fails_on_real_data"]["items"] == {3: "it still skips threads with a password"}, "a blank or null says nothing"
    assert run._real_data_held(w, {}) is True and ran == []
    assert len(back) == 1 and "item 3: it still skips threads with a password" in back[0]


def test_audits_word_on_another_build_or_another_item_holds_nothing_back(world, j2ft, monkeypatch):
    run, w, folder, _ = world
    write(run, READER)
    back = []
    monkeypatch.setattr(run, "_real_run_back", lambda w, detail: back.append(detail) or True)
    monkeypatch.setattr(run, "_read_said", lambda need: "yes")
    monkeypatch.setattr(run, "_dry_run_once", lambda *a, **k: "dry run")
    run.__dict__["fails_on_real_data"] = {"build": "an older build", "items": {3: "it fails"}}
    assert run._real_data_held(w, {}) == "dry run" and back == [], "said of an older build: the fix may have changed it"
    run.__dict__["fails_on_real_data"] = {"build": run._build(), "items": {7: "another item fails"}}
    assert run._real_data_held(w, {}) == "dry run" and back == [], "an item this real run does not check"


def test_audit_is_asked_for_the_field_with_its_rule():
    from sutra_app.engine import j2
    assert '"fails_on_real_data"' in j2.REAL_DATA_RULE and "sends the fix back" in j2.REAL_DATA_RULE
