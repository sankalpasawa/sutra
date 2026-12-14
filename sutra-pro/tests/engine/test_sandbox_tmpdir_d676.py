"""D676 (P192, R-42): the sandbox may not write the system temp folder, so Python's tempfile fell back to the working directory,
the folder under test (run j2-20261214-154559-ad04: W-7's tests/test_no_secrets.py wrote its fake token to a temp folder and then
found it in the product folder, failing 3 attempts). A sandboxed program gets its own writable temp folder beside the folder."""
import os
import sys

import pytest

from sutra_app.engine import j2, llm


def test_the_settings_let_the_run_read_and_write_its_own_temp_folder(tmp_path):
    folder, tmp = str(tmp_path / "f"), str(tmp_path / "t")
    fs = j2.sandbox_settings(folder, (), tmp)["filesystem"]
    assert tmp in fs["allowWrite"] and tmp in fs["allowRead"] and folder in fs["allowWrite"]
    assert j2.sandbox_settings(folder)["filesystem"]["allowWrite"] == [folder]      # no temp folder: as before


@pytest.mark.skipif(sys.platform != "darwin" or llm.bundled_srt()[1] is not None,
                    reason="needs the bundled srt on macOS (Linux CI lacks its rg and socat)")
def test_a_sandboxed_test_gets_a_temp_folder_outside_the_folder(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_SANDBOX", "1")
    folder = tmp_path / "app"
    (folder / "tests").mkdir(parents=True)
    (folder / "tests" / "t.py").write_text(
        "import os, sys, tempfile\nd = tempfile.mkdtemp()\nsys.exit(0 if not os.path.realpath(d).startswith(os.getcwd()) else 3)\n")
    rr = j2.sandbox_rerun(str(folder), ["python3", "{target}"], "tests/t.py", 60)
    assert rr["pass"] is True, rr["evidence"]
    assert not [x for x in os.listdir(tmp_path) if x.startswith(".rerun-")]      # the copy and the temp folder are removed
