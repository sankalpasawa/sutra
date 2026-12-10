"""SUT-80 (D632, P156): the validator fixes three form fields itself and says so, holds the rows that depend on a refused one instead of
refusing them, reports every fault of a real run in one message, and the run summary counts refusals per rule. Made-up run and
proposals: no network, no model."""
import json

from test_engine_patches import FT, j2ft, sort_proposals, sort_run  # noqa: F401


def _script(real, **rr):
    """The script row of the sort run, with its real run (checks item 3) changed by `rr`."""
    p = sort_proposals(real)[0]
    return {**p, "real_run": {**p["real_run"], **rr}}


def test_d632_code_fixes_sends_the_command_and_covers_itself_and_says_so(sort_run):
    make, real = sort_run
    run = make()
    row = {**_script(real, sends=False, hosts=["slack.com"], command=["/bin/bash", "-c", f"python3 sort_files.py {real}"]),
           "covers": [1, 3]}
    reg, refused, _ = run._register([row])
    assert reg and not refused, refused
    rr = reg[0]["real_run"]
    assert rr["sends"] is True and rr["command"] == ["python3", "sort_files.py", real] and reg[0]["covers"] == [1]
    kinds = {x["kind"] for x in run.autofixes}
    assert kinds == {"real_run_sends", "real_run_command", "real_run_covers"}, kinds
    said = [m["text"] for m in run.chat if m.get("who") == "system" and "Code fixed the plan's form itself" in m.get("text", "")]
    assert len(said) == 1 and "sends: true" in said[0] and "out of covers" in said[0]


def test_d632_a_shell_script_is_not_rewritten_and_every_fault_comes_in_one_message(sort_run):
    make, real = sort_run
    run = make()
    row = _script(real, command=["/bin/bash", "install.sh"], hosts=["http://bad host/"], expect=None)
    reg, refused, _ = run._register([row])
    assert not reg and len(refused) == 1 and len(run.rejections) == 1
    text = run.rejections[0]["reason"]
    assert "must start with python3" in text and "expect is missing" in text and "host" in text, text
    assert run.rejections[0]["key"][0] == "real_run", "the key is the first rule's, so P22's repeat rule reads it as before"


def test_d632_a_dependant_of_a_refused_row_is_held_then_registers_when_its_root_does(sort_run):
    make, real = sort_run
    run = make()
    script, test = sort_proposals(real)[:2]      # the test depends on "Build sort_files.py"
    broken = {**script, "real_run": {**script["real_run"], "expect": None}}
    reg, refused, _ = run._register([broken, test])
    assert [x.split(" (")[0] for x in refused] == ["Build sort_files.py"], refused
    assert "Write test_sort_files.py" in run.dep_held and len(run.rejections) == 1, "held, not refused"
    reg, refused, _ = run._register([script])
    assert not refused and [w["name"] for w in reg] == ["Build sort_files.py", "Write test_sort_files.py"]
    assert not run.dep_held


def test_d632_a_held_dependant_is_refused_once_its_root_is_dropped(sort_run):
    make, real = sort_run
    run = make()
    script, test, notes = sort_proposals(real)
    broken = {**script, "real_run": {**script["real_run"], "expect": None}}
    run._register([broken, test])
    assert "Write test_sort_files.py" in run.dep_held
    run._register([{**notes, "dependencies": [], "covers": [2], "name": "Write notes"}])      # the next proposal does not send the root
    assert not run.dep_held
    assert run.rejections[-1]["workflow"] == "Write test_sort_files.py" and "not sent again" in run.rejections[-1]["reason"]


def test_d632_the_summary_counts_refusals_per_rule(sort_run):
    make, real = sort_run
    run = make()
    run._register([_script(real, expect=None)])
    run._register([_script(real, hosts=["http://bad host/"])])
    run._write_summary()
    with open(run.dir / "summary.json" if hasattr(run.dir, "joinpath") else f"{run.dir}/summary.json") as f:
        by_rule = json.load(f)["validator_rejections_by_rule"]
    assert by_rule == {"real_run_expect": 1, "real_run_hosts": 1}, by_rule
