"""Follow-ups to P63/P64 (D483) and the folder, path and built-name rules of run j2-20261202-155710-7341 (P65 D484, P66 D485,
P67 D486). Made-up data and a scripted judge; the replay keeps only that run's paths, under a made-up home folder, with empty
key files. No network, no model."""
import os

from test_engine_patches import FT, Agents, digest_row, inbox_run, j2ft, mock_mode  # noqa: F401
from test_judge_gaps_inputs import MISSING, PRODUCER, scripted_judge

TESTS = ["test_sign_key_never_written_to_disk", "test_newsletter_privacy_footer_never_flagged", "test_second_run_same_day_does_not_send"]


def judge_on(j2ft, monkeypatch, weakest):
    """The judge holds every proposal back on `weakest`."""
    monkeypatch.setattr(j2ft.j2_change, "judged", lambda s, g, plan, c, m, names, change=None, previous=None: {
        n: {"score": 0.62, "weakest": weakest, "missing": [f"the {weakest} check falls short"]} for n in names})
    monkeypatch.setattr(j2ft.j2_change, "improve", lambda *a, **k: (a[2], list(a[3])))


def asked(run):
    return run.turn == "identity" and run.handoff.get("kind") == "limit"


# ---- D483 (P64 amended)
def test_d483_a_resend_with_no_new_dependency_counts_toward_the_judges_key(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    scripted_judge(j2ft, monkeypatch, lambda plan: False)
    Agents(run, monkeypatch, identity=lambda fmt, task: {"edits": [], "why": "", "plain": ""})
    run._agree([digest_row()])
    assert not asked(run)
    run._agree([digest_row()])      # D766: refused on the judge's kept verdict, the second time for this workflow and check
    assert run.rejections[-1]["key"] == ["judge", "inputs", "digest_send_record"] and asked(run), (run.turn, run.handoff)
    assert MISSING in run.handoff["reason"]


def test_d483_three_judge_rejections_with_one_weakest_check_ask_whatever_the_names(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    judge_on(j2ft, monkeypatch, "done_test")
    for n in ("digest_v1", "digest_v2"):
        run._agree([digest_row(id=n, name=n)])
        assert not asked(run), n
    run._agree([digest_row(id="digest_v3", name="digest_v3")])
    assert asked(run) and "held back 3 proposals of this stage for the same reason, their done_test" in run.handoff["reason"]


def test_d483_the_question_says_in_a_row_only_when_the_rejections_were(j2ft, inbox_run, monkeypatch, tmp_path):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    scripted_judge(j2ft, monkeypatch, lambda plan: False)
    run._agree([digest_row()])
    run._agree([PRODUCER])      # other work in between
    run._agree([digest_row(dependencies=["make_config"])])
    assert asked(run) and run.handoff["reason"].startswith("The same failure came back twice: "), run.handoff["reason"]
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261203-090000-0001")
    run._apply_output(FT)
    run.goal, run.budget, run.request = inbox_run.goal, 400, inbox_run.request
    os.makedirs(run._out_dir(), exist_ok=True)
    run.real = {"plan": {"workflows": []}, "checklist": []}
    judge_on(j2ft, monkeypatch, "done_test")
    run._agree([digest_row()])
    run._agree([digest_row()])
    assert asked(run) and run.handoff["reason"].startswith("The same failure came back twice in a row: "), run.handoff["reason"]


# ---- D484 (P65): the folder rule
def test_p65_a_real_run_may_read_the_folder_directly_holding_a_named_path_and_nothing_further_up(j2ft, tmp_path, monkeypatch):
    home = tmp_path / "home"
    (home / "pulse-inputs" / "deep").mkdir(parents=True)
    monkeypatch.setenv("HOME", str(home))
    brief = [j2ft.squash(f"Inputs: {home}/pulse-inputs/deep/members.csv: the list. Also ~/notes.txt.")]
    rr = lambda f: {"command": ["python3", "x.py"], "folder": f, "reads": []}
    run_dir = str(tmp_path / "run")
    os.makedirs(run_dir)
    assert j2ft.real_run_problems(rr(str(home / "pulse-inputs" / "deep")), brief, ["python3"], run_dir) == []
    up = j2ft.real_run_problems(rr(str(home / "pulse-inputs")), brief, ["python3"], run_dir)
    assert up and "is not named in the brief" in up[0]      # a higher ancestor: never
    own = j2ft.real_run_problems(rr(str(home)), brief, ["python3"], run_dir)      # ~/notes.txt's folder is the home folder
    assert own and all("is not named" not in p for p in own) and "may not be /, the home folder" in own[0]


# ---- D485 (P66): the brief's paths are charter facts
def test_p66_every_path_of_the_brief_becomes_a_charter_fact_word_for_word(j2ft, inbox_run):
    run = inbox_run
    run.request = ("Read ~/pulse-inputs/all_departments_members.csv: the staff. Key: /Users/someone/keys/key-1.json (scope "
                   "https://www.googleapis.com/auth/gmail.readonly). Token: /Users/someone/keys/slack_bot_token. Mail a@b.example.")
    goal = {"statement": "x", "done_when": ["y"], "facts": ["a@b.example"]}
    run._path_facts(goal)
    assert goal["facts"] == ["a@b.example", {"fact": "~/pulse-inputs/all_departments_members.csv", "kind": "path"},
                             {"fact": "/Users/someone/keys/key-1.json", "kind": "path"},
                             {"fact": "/Users/someone/keys/slack_bot_token", "kind": "path"}]
    run._path_facts(goal)
    assert len(goal["facts"]) == 4 and run._fact_problems(goal) == []
    assert "  - /Users/someone/keys/slack_bot_token" in j2ft.j2_realization.charter_text(goal).splitlines()


# ---- D486 (P67): a name the build has is no invented fact
def test_p67_a_corrected_check_may_name_tests_the_build_has(j2ft, inbox_run):
    run = inbox_run
    atom = {**digest_row()["atoms"][0], "verification": [
        {"text": "the send-safety tests are there", "type": "facts-present", "target": TESTS, "expect": True}]}
    w = {"covers": [1], "atoms": [atom]}
    check = lambda: j2ft.check_problems(atom, run._fact_source(), run.out["check_types"], rules=run._item_rules(w))
    assert any("not found in the charter" in p for p in check())
    with open(os.path.join(run._out_dir(), "test_pulse.py"), "w") as f:
        f.write("".join(f"def {t}():\n    pass\n" for t in TESTS))
    assert check() == []
    atom["verification"][0]["target"] = TESTS + ["Kaivan gets the digest at 09:00"]      # prose stays a fact to source
    assert any("Kaivan gets the digest" in p for p in check())


# ---- replay: pulse-main's real run of j2-20261202-155710-7341, paths only
def test_replay_pulse_mains_real_run_passes_the_new_validator(j2ft, tmp_path, monkeypatch):
    home = tmp_path / "Users" / "disha"
    proj, inputs, keys = home / "Documents" / "Sutra Pro" / "Pulse_slack_3", home / "pulse-inputs", home / "keys"
    for d in (proj, inputs, keys):
        d.mkdir(parents=True)
    for f in (inputs / "all_departments_members.csv", keys / "testlify-376719-a88889104fb2.json", keys / "slack_bot_token"):
        f.write_text("")      # no key contents
    monkeypatch.setenv("HOME", str(home))
    brief = (f"Inputs on this Mac - {inputs}/all_departments_members.csv: 75 active employees. - Google service account key: "
             f"{keys}/testlify-376719-a88889104fb2.json (scope https://www.googleapis.com/auth/gmail.readonly). - Slack bot "
             f"token: {keys}/slack_bot_token. Verify which channels")
    answer = f"I confirm both folders: {proj} (the project folder) and {inputs} (Pulse reads only all_departments_members.csv there)."
    rr = {"command": ["python3", "pulse.py", "--first-run", "--install-schedule"], "folder": str(proj), "reads": [str(inputs)],
          "checks": [17, 18], "expect": {"created": ["pulse_state.sqlite", "review_data.json", "runs/*/run.json", "runs/*/digest.txt"],
                                         "changed": [], "deleted": []},
          "settings": {"PULSE_MEMBERS_CSV": f"{inputs}/all_departments_members.csv"},
          "secret_files": {"PULSE_GOOGLE_KEY_FILE": f"{keys}/testlify-376719-a88889104fb2.json",
                           "PULSE_SLACK_TOKEN_FILE": f"{keys}/slack_bot_token"}}
    run_dir = str(tmp_path / "run")
    os.makedirs(run_dir)
    check = lambda texts: (j2ft.real_run_problems(rr, [j2ft.squash(t) for t in texts], ["python3"], run_dir)
                           + j2ft.real_run_env_problems(rr, [j2ft.squash(t) for t in texts], run_dir) + j2ft.real_run_expect_problems(rr))
    first = check([brief])      # at cycle 1: the reads folder now passes; the project folder waits for the Requester
    assert first == [f"real_run folder {proj} is not named in the brief or the Requester's answers: ask for it"], first
    assert check([brief, answer]) == []
