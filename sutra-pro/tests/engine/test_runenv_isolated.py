"""The look-up for a script's missing imports never runs what a builder wrote (D612, P143; round 5 finding 1).

`runenv.missing_imports` starts a python process to ask `importlib` whether each top-level import resolves. That process is the host's, outside the OS sandbox. It used to start with `-c` in the builder's
own folder, so the first `import json` of its own code found a `json.py` the builder (or a shell process it left running) had written there, and ran it with the app's environment. It now runs isolated
(`-I`), from a folder of its own, with the run environment. No model is called.
"""
from __future__ import annotations

import os
import subprocess
import sys

from sutra_app.engine import llm, runenv


def planted(folder, marker):
    """A builder folder whose files would each run, as the host's user, at the first import of a python started there."""
    code = f"open({str(marker)!r}, 'a').write('ran ' + __name__ + '\\n')\n"
    (folder / "json.py").write_text(code, encoding="utf-8")
    (folder / "sitecustomize.py").write_text(code, encoding="utf-8")
    (folder / "usercustomize.py").write_text(code, encoding="utf-8")
    (folder / "importlib").mkdir()
    (folder / "importlib" / "__init__.py").write_text(code, encoding="utf-8")
    (folder / "main.py").write_text("import zzz_not_a_module_r6\n", encoding="utf-8")
    return folder / "main.py"


def test_a_file_the_builder_wrote_is_not_run_by_the_look_up(tmp_path, monkeypatch):
    folder, marker = tmp_path / "out", tmp_path / "marker.txt"
    folder.mkdir()
    script = planted(folder, marker)
    monkeypatch.setenv("PYTHONPATH", str(folder))      # the app's own environment must not lead the look-up into the folder either
    assert runenv.missing_imports(sys.executable, str(script)) == ["zzz_not_a_module_r6"]
    assert not marker.exists(), marker.read_text(encoding="utf-8") if marker.exists() else ""


def test_a_module_built_beside_the_script_still_resolves(tmp_path):
    """The script's own folder counts (that is what the look-up is for): a built module is not reported missing, a real missing one is."""
    folder = tmp_path / "out"
    folder.mkdir()
    (folder / "built_here_r6.py").write_text("X = 1\n", encoding="utf-8")
    (folder / "main.py").write_text("import built_here_r6\nimport zzz_not_a_module_r6\nimport os\n", encoding="utf-8")
    assert runenv.missing_imports(sys.executable, str(folder / "main.py")) == ["zzz_not_a_module_r6"]


def test_the_look_up_starts_isolated_outside_the_builders_folder_with_the_run_environment(tmp_path, monkeypatch):
    """The three locks, each by what the process is started with (a start with the folder as its working folder, without `-I`, or with the app's whole environment, is a failure)."""
    folder = tmp_path / "out"
    folder.mkdir()
    (folder / "main.py").write_text("import zzz_not_a_module_r6\n", encoding="utf-8")
    monkeypatch.setenv("SUTRA_TEST_SECRET_R6", "not for a builder's folder")
    started = []
    real = subprocess.run

    def spy(argv, *args, **kw):
        started.append((list(argv), kw))
        return real(argv, *args, **kw)
    monkeypatch.setattr(runenv.subprocess, "run", spy)
    runenv.missing_imports(sys.executable, str(folder / "main.py"))
    (argv, kw), = started
    assert argv[1] == "-I", argv
    cwd = os.path.realpath(kw["cwd"])
    assert cwd and os.path.commonpath([cwd, os.path.realpath(folder)]) not in (cwd, os.path.realpath(folder)), cwd      # neither the folder nor a folder inside it or around it
    assert kw["env"] == llm.run_env() and "SUTRA_TEST_SECRET_R6" not in kw["env"]


def test_a_program_that_cannot_be_found_is_no_answer(tmp_path):
    (tmp_path / "main.py").write_text("import zzz_not_a_module_r6\n", encoding="utf-8")
    assert runenv.missing_imports(str(tmp_path / "nope"), str(tmp_path / "main.py")) is None
