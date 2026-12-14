"""D642 (P163): a built folder with no environment of its own runs its python commands with the interpreter environments are made
with, never the first bare `python3` on PATH. Run j2-20261214-044915-c99f: in the sandbox `python3` was macOS's 3.9 while builders
are told 3.11; run j2-20261214-061735-8948 W-9's test failed there with "No module named 'pytest'"."""
import os
import sys

from sutra_app.engine import j2
from test_sandbox_runtime import needs_bundled_srt

NEEDS_310 = "import sys\nassert sys.version_info >= (3, 10), sys.version\nprint('new enough')\n"


def test_p163_a_bare_python3_becomes_the_engines_interpreter(monkeypatch):
    monkeypatch.setenv("J2_RUN_PYTHON", sys.executable)
    monkeypatch.setenv("PATH", "/usr/bin:/bin")              # macOS: /usr/bin/python3 is 3.9, none the engine accepts
    env = j2.form_python_env("python3")
    assert env and os.path.realpath(env["python"]) == os.path.realpath(sys.executable)
    assert j2.run_command(["python3", "tests/test_x.py"], env) == [env["python"], "tests/test_x.py"]
    assert j2.run_command(["bash", "x.sh"], env) == ["bash", "x.sh"], "only a python command changes"


def test_p163_no_interpreter_means_the_command_runs_as_written(monkeypatch):
    monkeypatch.setenv("PATH", "/usr/bin:/bin")
    monkeypatch.setattr(j2.j2_runenv, "interpreter", lambda: (None, "none found"))
    assert j2.form_python_env("python3") is None
    assert j2.run_command(["python3", "t.py"], j2.form_python_env("python3")) == ["python3", "t.py"]


def test_p163_a_python_the_engine_accepts_and_a_non_python_are_left_alone(monkeypatch):
    monkeypatch.setenv("J2_RUN_PYTHON", sys.executable)
    assert j2.form_python_env(sys.executable) is None
    assert j2.form_python_env("bash") is None


def test_p163_a_rerun_with_an_old_python3_first_on_path_uses_the_new_one(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setenv("J2_RUN_PYTHON", sys.executable)
    monkeypatch.setenv("PATH", "/usr/bin:/bin")              # macOS: /usr/bin/python3 is 3.9
    folder = tmp_path / "app"
    folder.mkdir()
    (folder / "test_new.py").write_text(NEEDS_310)
    res = j2.sandbox_rerun(str(folder), ["python3", "{target}"], "test_new.py", 60)
    assert res["pass"] is True and "new enough" in res["output"], res


@needs_bundled_srt
def test_p163_real_srt_reruns_with_the_engines_interpreter(tmp_path, monkeypatch):
    home = tmp_path / "home"      # srt denies reads under ~; a temp HOME keeps this interpreter readable (as in D637's test)
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)
    monkeypatch.setenv("J2_RUN_PYTHON", sys.executable)
    folder = tmp_path / "app"
    folder.mkdir()
    (folder / "test_new.py").write_text(NEEDS_310)
    res = j2.sandbox_rerun(str(folder), ["python3", "{target}"], "test_new.py", 60)
    assert res["pass"] is True and "new enough" in res["output"], res
