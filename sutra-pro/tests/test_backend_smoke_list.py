"""The named backend gates run in CI: scripts/backend_smoke.sh lists them, and every path it lists exists.

The smoke gate is what `sutra-pro-ci` runs (one job, `scripts/backend_smoke.sh`). Two named gates once ran only in the local full gate
(`scripts/gate.sh`): the D549 argv pin and the pre-paint CSP test. This test pins that they are in the smoke script's pytest arguments, so
dropping one is a red test and not a silent hole, and that no listed path has gone missing (pytest would only say "file not found" in CI).
"""

import re
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "backend_smoke.sh"

# what the script must run, and the test inside each that is the reason it is there
NAMED = {
    "tests/connectors/test_claude_argv_persist.py": "D549",
    "tests/connectors/test_claude_windows_cmd.py": "test_the_longest_realistic_line_on_windows_leaves_room",
    "tests/connectors/test_worker_sandbox.py": "test_flag_off_is_the_command_the_builder_made_before_this_change",
    "tests/webhost/test_webui.py": "test_the_pre_paint_theme_script_of_the_real_index_is_allowed_by_the_csp",
    "tests/ui/test_legacy_ui_frozen.py": "test_no_new_file_of_any_kind_is_added_under_sutra_app_ui",
    "tests/webhost/test_legacy_redirect.py": "",
    "tests/e2e/test_scenario_followup.py": "test_a_follow_up_after_a_stopped_run_starts_fresh_with_the_old_files_as_upstream",
    "tests/live/test_live_app_smoke.py": "test_the_dry_run_goes_through_every_path_against_the_fake_clis_without_a_model_and_exits_zero",
}

# the files that were once RED_FILES (out of CI, so main hid them) and the two added with them: a known failure in one is an xfail that names
# its ticket, never a file left out of the gate
ONCE_RED = ("tests/library/test_lib_records.py", "tests/library/test_lib_wire.py", "tests/library/test_lib_reuse_runs.py",
            "tests/e2e/test_scenario_followup.py", "tests/live/test_live_app_smoke.py")
# a ticket key: SUT-<number>, a filed key only (SUT-66: no SUT-TBD-<n> placeholder any more)
TICKET = re.compile(r'reason\s*=\s*"SUT-\d+:')


def args_of(text: str) -> list[str]:
    """The words of the `ARGS=( ... )` array (the pytest paths), comments dropped."""
    code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
    block = re.search(r"^ARGS=\((.*?)\)\n", code, re.S | re.M)
    assert block, "no ARGS=( ... ) array in scripts/backend_smoke.sh"
    return block.group(1).replace('"${TOP_LEVEL[@]}"', "").split()


def runs(path: str, args: list[str]) -> bool:
    """The script runs `path` when it names the file or the folder that holds it (a folder joins every test file in it to the gate)."""
    return path in args or str(PurePosixPath(path).parent) in args


def test_the_script_runs_the_named_gates():
    args = args_of(SCRIPT.read_text(encoding="utf-8"))
    for path in NAMED:
        assert runs(path, args), f"scripts/backend_smoke.sh does not run {path}: CI would never see it"


def test_every_listed_path_exists_and_holds_the_test_that_is_the_reason_for_it():
    for path, needle in NAMED.items():
        file = ROOT / path
        assert file.is_file(), f"{path} is listed in scripts/backend_smoke.sh but does not exist"
        assert needle in file.read_text(encoding="utf-8"), f"{path} no longer holds {needle!r}: the gate it was added for is gone"
    for arg in args_of(SCRIPT.read_text(encoding="utf-8")):
        if arg.startswith("tests/") and "*" not in arg:
            assert (ROOT / arg).exists(), f"{arg} is in the ARGS of scripts/backend_smoke.sh and does not exist"


def red_files_of(text: str) -> list[str]:
    """The words of the `RED_FILES=( ... )` array, comments dropped."""
    code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
    block = re.search(r"^RED_FILES=\((.*?)\)", code, re.S | re.M)
    assert block, "no RED_FILES=( ... ) array in scripts/backend_smoke.sh"
    return [w for w in block.group(1).split() if not w.startswith("#")]


def bad_xfails(text: str) -> list[str]:
    """Every pytest.mark.xfail(...) of a file that is not strict or does not name a ticket key, as its first line."""
    found = []
    for m in re.finditer(r"pytest\.mark\.xfail\b(\((?:[^()]|\([^()]*\))*\))?", text):
        args = m.group(1) or ""
        if "strict=True" not in args or not TICKET.search(args):
            found.append(m.group(0).splitlines()[0])
    return found


# mutation: put a file back into RED_FILES -> this test goes red
def test_red_files_is_empty_so_no_test_file_is_left_out_of_ci():
    assert red_files_of(SCRIPT.read_text(encoding="utf-8")) == [], "mark a known failure xfail(strict=True) with its ticket instead"


# mutation: drop strict=True or the ticket from an xfail in one of these files, or add a bare @pytest.mark.xfail -> this test goes red
def test_every_xfail_in_the_once_red_files_is_strict_and_names_a_ticket():
    args = args_of(SCRIPT.read_text(encoding="utf-8"))
    for path in ONCE_RED:
        assert runs(path, args), f"scripts/backend_smoke.sh does not run {path}"
        assert bad_xfails((ROOT / path).read_text(encoding="utf-8")) == [], path


def test_the_readers_see_an_empty_red_list_and_every_kind_of_bad_xfail():
    assert red_files_of("# RED_FILES=(tests/x.py)\nRED_FILES=()\n") == []
    assert red_files_of("RED_FILES=(\n  tests/a.py\n)\n") == ["tests/a.py"]
    good = '@pytest.mark.xfail(strict=True, reason="SUT-61: x")\nM = pytest.mark.xfail(strict=True, reason="SUT-7: y (z)")\n'
    assert bad_xfails(good) == []
    for bad in ('@pytest.mark.xfail\n', '@pytest.mark.xfail(reason="SUT-61: x")\n', '@pytest.mark.xfail(strict=True, reason="flaky")\n',
                '@pytest.mark.xfail(strict=True, reason="SUT-TBD-1: y")\n', '@pytest.mark.xfail(strict=True, reason="SUT-: y")\n',
                '@pytest.mark.xfail(strict=True)\n', 'pytest.param(1, marks=pytest.mark.xfail(strict=True, reason="see SUT-61"))\n'):
        assert len(bad_xfails(bad)) == 1, bad


def test_the_array_reader_sees_every_path_of_a_multi_line_array():
    text = '# ARGS=(tests/commented_out.py)\nARGS=("${TOP_LEVEL[@]}" tests/a tests/b.py\n      tests/c.py)\nfor f in x; do :; done\n'
    assert args_of(text) == ["tests/a", "tests/b.py", "tests/c.py"]


# mutation: name the shell's test files one by one again and leave one out -> this test goes red
def test_every_test_file_of_the_builders_shell_runs_in_ci():
    args = args_of(SCRIPT.read_text(encoding="utf-8"))
    ran = set()
    for arg in args:
        ran.update(p.relative_to(ROOT).as_posix() for p in ROOT.glob(arg)) if "*" in arg else ran.add(arg)
    shell = {p.relative_to(ROOT).as_posix() for pattern in ("test_shell_*.py", "test_builder_shell_*.py") for p in (ROOT / "tests" / "connectors").glob(pattern)}
    assert shell and shell <= ran, sorted(shell - ran)
    assert all(any(ROOT.glob(arg)) for arg in args if "*" in arg), "a pattern that matches no file would run nothing"
