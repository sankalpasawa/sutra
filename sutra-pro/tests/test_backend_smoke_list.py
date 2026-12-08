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
}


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


def test_the_array_reader_sees_every_path_of_a_multi_line_array():
    text = '# ARGS=(tests/commented_out.py)\nARGS=("${TOP_LEVEL[@]}" tests/a tests/b.py\n      tests/c.py)\nfor f in x; do :; done\n'
    assert args_of(text) == ["tests/a", "tests/b.py", "tests/c.py"]
