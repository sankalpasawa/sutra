"""D795 (S6): the prompts of a project run, pinned before the doc/folder/tools predicates of j2.py were collapsed.

`scripts/record_engine_golden.py` has no project scenario, so this test runs the host's project output (the records harness's "doc"
scenario, tests/library/test_lib_records.py) offline, with builder tools on and off, and holds every call's function and the sha of its
system text and prompt to `fixtures/project_prompts_d795.json`. A refactor of the predicates must leave the project path byte for byte.
Re-record (only when a prompt change is meant, and say why in the commit): `SUTRA_RECORD_PROJECT_PIN=1` and run this test.
"""
import json
import os
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
GOLDEN = REPO / "tests" / "engine" / "fixtures" / "project_prompts_d795.json"      # golden/ holds the record script's files only
BRIEF = ("Check the details of the app in the repo and update the J2 prototype so that its settings page matches the app: look at the "
         "settings code, list what differs, change the prototype page to match, and say what you verified and what is left to do.")

HARNESS = textwrap.dedent(r'''
    import hashlib, importlib.util, json, os, re, sys, time
    from pathlib import Path
    repo, out, tools, brief = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], sys.argv[4]
    spec = importlib.util.spec_from_file_location("rec", repo / "scripts" / "record_engine_golden.py")
    rec = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(rec)
    base = out / "work"
    (base / "library").mkdir(parents=True)
    for name in list(os.environ):
        if name.startswith(("J2_", "STUDIO_")):
            del os.environ[name]
    env = {**rec.COMMON_ENV, "J2_REALIZATION": "1", "J2_AGENT_TOOLS": tools, **rec.PINNED_ENV, "J2_RUNS_DIR": base / "runs",
           "J2_MEMORY_FILE": base / "memory" / "lessons.jsonl", "J2_PLAYBOOK_FILE": base / "memory" / "playbooks.jsonl",
           "J2_LIBRARY_DIR": base / "library"}
    for key, value in env.items():
        os.environ[key] = str(value)
    from sutra_app.engine import llm
    llm.configure(mock=True)
    from sutra_app.engine import capabilities, j2
    j2.j2_check.find_chrome = lambda: None
    j2.J2Run._machine_facts = lambda self: rec.MACHINE_FACTS
    capabilities.register(j2)
    run = j2.J2Run(run_dir=base / "runs" / "j2-20261104-100004-7f3a")
    run.set_output("project")
    assert run.user_says(brief) is True
    end = time.time() + 240
    while run.status != "waiting" or run.lock.locked():
        assert time.time() < end, "the run did not stop"
        time.sleep(0.003)
    for _ in range(6):      # answer what a person would: a conflict with the simpler option, a limit with "keep working"
        if not run.paused:
            break
        assert run.user_says("Option 2" if run.paused["kind"] == "conflict" else "1")
        end = time.time() + 240
        while run.status != "waiting" or run.lock.locked():
            assert time.time() < end, "the run did not stop"
            time.sleep(0.003)
    roots = sorted({str(base), str(base.resolve()), str(base).replace("\\", "/"), str(base.resolve()).replace("\\", "/")}, key=len, reverse=True)

    def norm(text):      # the run's own folder is a temp path: the same name on every machine
        text = str(text)
        for r in roots:
            text = text.replace(r, "<base>")
        # D795: a file written on Windows has CRLF line ends, so its size in a folder listing and its text differ from Linux's (CI)
        text = re.sub(r"\(\d+ B\)", "(<size>)", text.replace("\r\n", "\n").replace("\\r\\n", "\\n"))
        return text.replace("\\\\", "/").replace("\\", "/")
    rows = [json.loads(line) for line in open(os.path.join(run.dir, "calls.jsonl"), encoding="utf-8") if line.strip()]
    print(json.dumps({"outcome": run.outcome, "calls": [[c["fn"], rec.digest(norm(c["system"])), rec.digest(norm(c["prompt"]))]
                                                         for c in rows]}))
''')


def run_project(tmp_path: Path, tools: str) -> dict:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("J2_", "STUDIO_", "SUTRA_"))}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PYTHONPATH"] = f"{REPO}{os.pathsep}{env['PYTHONPATH']}" if env.get("PYTHONPATH") else str(REPO)
    folder = tmp_path / f"tools{tools}"
    folder.mkdir()
    done = subprocess.run([sys.executable, "-c", HARNESS, str(REPO), str(folder), tools, BRIEF], env=env, cwd=folder,
                          capture_output=True, text=True, timeout=600)
    assert done.returncode == 0, done.stderr[-3000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.mark.parametrize("tools", ["1", "0"], ids=["tools-on", "tools-off"])
def test_the_project_runs_prompts_are_the_pinned_ones(tmp_path, tools):
    got = run_project(tmp_path, tools)
    pinned = json.loads(GOLDEN.read_text(encoding="utf-8")) if GOLDEN.exists() else {}
    if os.environ.get("SUTRA_RECORD_PROJECT_PIN") == "1":
        pinned[f"tools{tools}"] = got
        GOLDEN.write_text("{\n" + ",\n".join(
            f' "{k}": {{"outcome": {json.dumps(v["outcome"])}, "calls": [\n' + ",\n".join("  " + json.dumps(c) for c in v["calls"]) + "\n ]}"
            for k, v in sorted(pinned.items())) + "\n}\n", encoding="utf-8", newline="\n")      # one call per line
    want = pinned[f"tools{tools}"]
    assert got["outcome"] == want["outcome"]
    assert {"adaptation", "audit"} <= {c[0] for c in want["calls"]} and any(c[0].startswith("W-") for c in want["calls"]), \
        "the pin holds Adaptation's, a builder's and Audit's prompts"
    assert len(got["calls"]) == len(want["calls"]), (len(got["calls"]), len(want["calls"]))
    for i, (a, b) in enumerate(zip(want["calls"], got["calls"])):
        assert a == b, f"call {i + 1} ({a[0]}) differs: {a} != {b}"
