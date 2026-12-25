"""D822 (P300; was D819, P298 before main took both): a builder may install packages. In the sandbox `npm install three` failed (its cache, ~/.npm, is not writable), and its 1,075 files
(29 MB) would break the folder limits (200 files, 5 MB). Now package managers keep downloads in the folder's .sutra-cache, removed after the call,
and installed folders (node_modules, a virtual environment) count toward no limit and are no file the builder wrote."""
import json
import os
from pathlib import Path

from test_engine_patches import j2, make_run, mock_mode  # noqa: F401  (fixtures)


def tools_call(run, make):
    from sutra_app.engine import llm
    run._apply_output("website")
    cwd = Path(run.dir) / "out"
    cwd.mkdir(parents=True, exist_ok=True)
    tools = {"tools": ["Read", "Write", "Bash"], "allow": ["Read", "Write", "Bash"], "cwd": str(cwd), "root": str(run.dir), "usd": 1.0,
             "log_chars": 200, "max_files": 5, "max_bytes": 10_000}

    def mock():
        make(cwd)
        llm.LAST_META["tool_calls"] = []
        return json.dumps({"say": "built"})
    run.call("identity", '{"say": str}', "build it", mock, tools=tools)
    return cwd, run.call_log[-1]["tools"]


def test_installed_packages_and_caches_count_toward_no_limit_and_the_cache_stays_for_the_run(j2, make_run):
    run = make_run()
    run.post("user", "go")

    def make(cwd):
        (cwd / "index.html").write_text("<script src='node_modules/three/build/three.module.js'></script>")
        (cwd / "package.json").write_text('{"dependencies": {"three": "0.170.0"}}')
        lib = cwd / "node_modules" / "three" / "build"
        lib.mkdir(parents=True)
        for i in range(40):
            (lib / f"part{i}.js").write_text("x" * 1000)
        venv = cwd / "tools-env"
        (venv / "lib").mkdir(parents=True)
        (venv / "pyvenv.cfg").write_text("home = /usr/bin\n")
        (venv / "lib" / "big.py").write_text("y" * 20_000)
        (cwd / ".sutra-cache" / "npm").mkdir(parents=True)
        (cwd / ".sutra-cache" / "npm" / "blob").write_text("z" * 50_000)
    cwd, rec = tools_call(run, make)
    assert rec["over_limits"] == [] and rec["folder_files"] == 2
    assert sorted(w["path"] for w in rec["files_written"]) == ["index.html", "package.json"]
    # D888: the cache stays for the run's later builders (the host removes it when the run ends)
    assert (cwd / ".sutra-cache" / "npm" / "blob").exists() and (cwd / "node_modules" / "three" / "build" / "part0.js").exists()


def test_the_builders_own_files_still_count(j2, make_run):
    run = make_run()
    run.post("user", "go")
    import pytest
    with pytest.raises(j2.BuilderToolFault, match="6 files, over J2_AGENT_MAX_FILES"):
        tools_call(run, lambda cwd: [(cwd / f"page{i}.html").write_text("p") for i in range(6)])


def test_a_folder_named_env_that_is_no_virtual_environment_is_the_teams_work(j2):
    root = os.path.realpath(os.getcwd())
    assert j2.installed_path(root, os.path.join("out", "node_modules", "a.js"))
    assert not j2.installed_path(root, os.path.join("out", "env", "settings.py"))
    # a wave's snapshot may list a cache file another member's cleanup removed (horse run, 25 Dec: FileNotFoundError .sutra-cache/scuff.js)
    assert j2.installed_path(root, os.path.join("out", j2.WORK_CACHE, "scuff.js"))


def test_the_folder_limits_a_builder_gets_are_the_owners_settings(j2, monkeypatch):
    """D884: the engine reads both limits from the settings the app passes; one team's file wins over the file for every team."""
    from sutra_app.engine.spec import EngineSettings

    def limits(*layers):
        for name, value in EngineSettings.layered({}, *layers, {}).to_env().items():
            monkeypatch.setenv(name, value)
        return int(j2.agent_setting("J2_AGENT_MAX_FILES")), int(j2.agent_setting("J2_AGENT_MAX_BYTES"))
    assert limits(None, None) == (10_000, 1_000_000_000)
    assert limits({"agent_max_files": 300, "agent_max_bytes": 7_000_000}, {"agent_max_bytes": 9_000_000}) == (300, 9_000_000)


def test_each_shell_points_package_caches_into_the_folder(tmp_path):
    from sutra_app.connectors import env
    from sutra_app.engine import j2 as engine
    caches = env.work_caches(str(tmp_path))
    root = os.path.join(os.path.realpath(tmp_path), ".sutra-cache")
    assert caches["npm_config_cache"] == os.path.join(root, "npm") and caches["PIP_CACHE_DIR"] == os.path.join(root, "pip")
    assert all(v.startswith(root + os.sep) for v in caches.values()) and not any(env.is_secret_name(k) for k in caches)
    assert env.WORK_CACHE == engine.WORK_CACHE      # the folder the engine removes is the one the shells write
