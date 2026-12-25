"""The GitHub workflows (.github/workflows): structure checked with PyYAML, without a network and without GitHub.

Two layers. The RULES are small functions over a parsed workflow (pinned actions, permissions, secrets, untrusted input); they
are applied to every workflow in the folder, so the next workflow added is held to them too, and each rule is proved on
synthetic bad workflows so it cannot go quiet. The SHAPE tests pin what ci.yml (the smoke gate, webui, layout, e2e, desktop, package: every job, its time limit and its steps) and release-wheel.yml promise (docs/RELEASE.md).
"""
import fnmatch
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
# the workflows of this product live at the root of the Sutra repository, next to the old product's, with a sutra-pro- prefix (D98)
WORKFLOWS = ROOT.parent / ".github" / "workflows"
PREFIX = "sutra-pro-"

# the majors the release work package pins (a major tag moves with fixes; a branch would move with anything)
MAJORS = {
    "actions/checkout": "v4",
    "astral-sh/setup-uv": "v5",
    "actions/setup-node": "v4",
    "actions/upload-artifact": "v4",
    "softprops/action-gh-release": "v2",
}


def workflow_paths():
    return sorted([*WORKFLOWS.glob(PREFIX + "*.yml"), *WORKFLOWS.glob(PREFIX + "*.yaml")])


def load(path):
    return yaml.safe_load(Path(path).read_text(encoding="utf-8"))


def named(name):
    return load(WORKFLOWS / (PREFIX + name))


# ---------------------------------------------------------------- the rules (functions over a parsed workflow)

def triggers(wf):
    """The `on:` table as a dict. PyYAML follows YAML 1.1, where a bare `on` is the boolean True: look under both keys."""
    on = wf["on"] if "on" in wf else wf[True]
    if isinstance(on, str):
        return {on: None}
    if isinstance(on, list):
        return {name: None for name in on}
    return on


def steps_of(job):
    return job.get("steps", [])


def all_uses(wf):
    """(where, uses) for every action a workflow uses: steps and reusable-workflow jobs."""
    for job_id, job in wf["jobs"].items():
        if "uses" in job:
            yield f"jobs.{job_id}", job["uses"]
        for index, step in enumerate(steps_of(job)):
            if "uses" in step:
                yield f"jobs.{job_id}.steps[{index}]", step["uses"]


# a version tag (v4, v4.1.7, 4.1.7) or a full commit sha; a branch name (main, master, latest, release/v1) is neither
PINNED_REF = re.compile(r"v?[0-9]+(?:\.[0-9]+){0,2}|[0-9a-f]{40}")


def unpinned(uses):
    """Why an action reference is not pinned to a version tag, or None when it is."""
    if uses.startswith("./"):
        return None                       # an action of this very repository
    if uses.startswith("docker://"):
        return "a docker image is not pinned by a version tag"
    if "@" not in uses:
        return "has no @ref"
    ref = uses.rsplit("@", 1)[1]
    return None if PINNED_REF.fullmatch(ref) else f"@{ref} is not a version tag"


SECRET_VALUE = re.compile(r"\bsecrets\.|\bgithub\.token\b")
PRINTER = re.compile(r"\b(?:echo|printf|print|cat|tee)\b")
ENV_DUMPERS = [
    re.compile(p) for p in (
        r"\bset\s+-[a-zA-Z]*x", r"\bset\s+-o\s+xtrace", r"\b(?:ba|z)?sh\s+-[a-zA-Z]*x", r"\bprintenv\b",
        r"(?:^|[;&|]\s*)env\s*(?:$|[;&|])", r"\bexport\s+-p\b", r"\bdeclare\s+-[a-zA-Z]*p",
    )
]


def logical_lines(script):
    """A script as the shell reads it: a backslash continuation joins lines, and a here-document body joins the line that opens it."""
    lines = script.replace("\\\n", " ").splitlines()
    out, i = [], 0
    while i < len(lines):
        line, i = lines[i], i + 1
        opening = re.search(r"<<-?\s*['\"]?(\w+)['\"]?", line)
        if opening:
            body = []
            while i < len(lines) and lines[i].strip() != opening.group(1):
                body.append(lines[i])
                i += 1
            i += 1                                    # the terminator line
            line = " ".join([line, *body])
        out.append(line)
    return out


def secret_leaks(wf):
    """Run steps that put a secret where the log or a later step can read it. A heuristic, strict on purpose:
    - a ${{ secrets.* }} written into the script text (it must arrive through env:);
    - a printing command (echo, printf, cat, tee) on a line that names a secret-bearing variable and does not redirect it;
    - a command that dumps the environment or traces commands (set -x, env, printenv) in a step that holds a secret."""
    leaks = []
    for job_id, job in wf["jobs"].items():
        for index, step in enumerate(steps_of(job)):
            if "run" not in step:
                continue
            where = f"jobs.{job_id}.steps[{index}]"
            script = str(step["run"])
            if re.search(r"\$\{\{[^}]*\bsecrets\.", script):
                leaks.append(f"{where}: a secret is written into the script text")
            env = {**(wf.get("env") or {}), **(job.get("env") or {}), **(step.get("env") or {})}
            names = [k for k, v in env.items() if SECRET_VALUE.search(str(v))]
            if not names:
                continue
            lines = logical_lines(script)
            if any(p.search(line) for p in ENV_DUMPERS for line in lines):
                leaks.append(f"{where}: dumps the environment or traces commands while it holds {names}")
            for line in lines:
                refs = any(re.search(rf"\$\{{?{re.escape(n)}\b", line) for n in names)
                if refs and PRINTER.search(line) and ">" not in line:
                    leaks.append(f"{where}: prints a secret-bearing variable: {line.strip()}")
    return leaks


SAFE_CONTEXTS = {"matrix", "runner", "env", "steps", "needs", "strategy", "job"}


def untrusted_in_run(wf):
    """${{ }} expressions inside a run: script that read a context other than the safe ones. A tag, a branch name, an input or
    a pull request title is attacker-chosen text; written into the script it becomes code. It belongs in env:, quoted."""
    found = []
    for job_id, job in wf["jobs"].items():
        for index, step in enumerate(steps_of(job)):
            for expression in re.findall(r"\$\{\{(.*?)\}\}", str(step.get("run", "")), re.S):
                bare = re.sub(r"'[^']*'", "''", expression)
                for token in re.findall(r"[A-Za-z_][\w-]*(?:\.[\w*-]+)*\(?", bare):
                    if token.endswith("(") or token in ("true", "false", "null"):
                        continue
                    if token.split(".")[0] not in SAFE_CONTEXTS:
                        found.append(f"jobs.{job_id}.steps[{index}]: ${{{{ {expression.strip()} }}}} reads {token}")
    return found


def permission_problems(wf):
    """The top-level permissions: a table of read, write or none (least privilege starts from `contents: read`)."""
    perms = wf.get("permissions")
    if not isinstance(perms, dict) or not perms:
        return ["no top-level permissions table"]
    return [f"{scope}: {level!r} is not read, write or none" for scope, level in perms.items() if level not in ("read", "write", "none")]


def effective_permissions(wf, job):
    return job.get("permissions", wf.get("permissions"))


def cannot_write_release(wf):
    """Jobs that upload to a release without being able to write contents."""
    bad = []
    for job_id, job in wf["jobs"].items():
        if any(str(s.get("uses", "")).startswith("softprops/action-gh-release@") for s in steps_of(job)):
            perms = effective_permissions(wf, job)
            if not isinstance(perms, dict) or perms.get("contents") != "write":
                bad.append(job_id)
    return bad


def step_texts(step):
    """The names a step sets in env and its run script, as (kind, text)."""
    for key in (step.get("env") or {}):
        yield "env", key
    if "run" in step:
        yield "run", str(step["run"])


def env_names_and_scripts(wf):
    """Every env variable name and every run script of a workflow, as (where, text)."""
    for key in (wf.get("env") or {}):
        yield "env", key
    for job_id, job in wf["jobs"].items():
        for key in (job.get("env") or {}):
            yield f"jobs.{job_id}.env", key
        for index, step in enumerate(steps_of(job)):
            for kind, text in step_texts(step):
                yield f"jobs.{job_id}.steps[{index}].{kind}", text


def mentions(wf, name):
    return [where for where, text in env_names_and_scripts(wf) if re.search(rf"\b{name}\b", text)]


def strings(node):
    """Every string in a parsed document, keys included."""
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for key, value in node.items():
            yield from strings(key)
            yield from strings(value)
    elif isinstance(node, list):
        for item in node:
            yield from strings(item)


def needs_of(job):
    needs = job.get("needs", [])
    return [needs] if isinstance(needs, str) else list(needs)


def needs_closure(wf, job_id):
    """Every job that job_id waits for, directly or through others."""
    seen, todo = set(), needs_of(wf["jobs"][job_id])
    while todo:
        current = todo.pop()
        if current not in seen:
            seen.add(current)
            todo += needs_of(wf["jobs"][current])
    return seen


def commands(job):
    return [str(step["run"]).strip() for step in steps_of(job) if "run" in step]


def action_steps(job, prefix):
    return [step for step in steps_of(job) if str(step.get("uses", "")).startswith(prefix)]


def synthetic(*steps, env=None, job_env=None, permissions=None, job_permissions=None):
    """A minimal parsed workflow with one job, for proving a rule on a bad example."""
    job = {"runs-on": "ubuntu-latest", "steps": list(steps)}
    if job_env:
        job["env"] = job_env
    if job_permissions:
        job["permissions"] = job_permissions
    wf = {"name": "x", True: "push", "jobs": {"j": job}}
    if env:
        wf["env"] = env
    if permissions:
        wf["permissions"] = permissions
    return wf


# ---------------------------------------------------------------- every workflow in the folder

# mutation: add a file sutra-pro-x.yml to .github/workflows (or restore sutra-pro-release-gate.yml) -> this test goes red
def test_the_expected_workflows_exist_and_no_other_sutra_pro_workflow_does():
    names = {p.name for p in workflow_paths()}
    assert names == {"sutra-pro-ci.yml", "sutra-pro-vendor-check.yml", "sutra-pro-release-wheel.yml", "sutra-pro-release-macos.yml", "sutra-pro-release-windows.yml"}, \
        "a new sutra-pro workflow needs its own pinned shape tests and a row in docs/RELEASE.md"


# mutation: recreate scripts/release_gate.py (or the workflow, or one of the others) -> this test goes red
def test_the_dormant_release_gate_stays_deleted():
    """D567: the gate workflow, the evidence and gate scripts, the benchmark and their tests are gone; the gates are the sutra-pro-ci jobs."""
    assert not (WORKFLOWS / "sutra-pro-release-gate.yml").exists()
    for gone in ("scripts/release_evidence.py", "scripts/release_gate.py", "scripts/bench_release_gate.py",
                 "tests/release/test_release_evidence.py", "tests/release/test_release_gate.py"):
        assert not (ROOT / gone).exists(), gone


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_every_workflow_parses_into_a_named_workflow_with_jobs(path):
    wf = load(path)
    assert isinstance(wf, dict)
    assert isinstance(wf.get("name"), str) and wf["name"]
    assert triggers(wf), "no trigger"
    assert isinstance(wf.get("jobs"), dict) and wf["jobs"], "no jobs"
    for job_id, job in wf["jobs"].items():
        assert "runs-on" in job or "uses" in job, f"job {job_id} has no runner"
        assert job.get("steps") or "uses" in job, f"job {job_id} has no steps"
        for step in steps_of(job):
            assert ("run" in step) != ("uses" in step), f"job {job_id}: a step needs exactly one of run and uses: {step}"


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_every_uses_is_pinned_to_a_version_tag_never_a_branch(path):
    problems = [f"{where}: {ref} {why}" for where, ref in all_uses(load(path)) if (why := unpinned(ref))]
    assert not problems, problems


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_the_known_actions_stay_on_the_majors_the_package_pinned(path):
    for where, ref in all_uses(load(path)):
        action, _, version = ref.partition("@")
        if action in MAJORS:
            assert version == MAJORS[action], f"{where}: {ref} should be {action}@{MAJORS[action]}"


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_every_workflow_sets_top_level_permissions(path):
    assert permission_problems(load(path)) == [], "set permissions: at the top of the file, least privilege first"


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_no_workflow_runs_on_pull_request_target_or_a_schedule(path):
    """pull_request_target runs with write permissions on code from a fork; no workflow here needs it."""
    assert not {"pull_request_target", "schedule", "workflow_run"} & set(triggers(load(path)))


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_no_run_step_echoes_a_secret(path):
    assert secret_leaks(load(path)) == []


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_run_scripts_take_attacker_chosen_text_only_through_env(path):
    assert untrusted_in_run(load(path)) == []


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_a_job_that_uploads_to_a_release_can_write_contents(path):
    assert cannot_write_release(load(path)) == []


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_live_and_browser_suites_are_never_switched_on(path):
    wf = load(path)
    assert mentions(wf, "SUTRA_LIVE") == [] and mentions(wf, "SUTRA_BROWSER") == []


@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
# mutation: add SUTRA_SLOW: "1" to the ci job env -> this test goes red
def test_the_slow_suites_are_never_switched_on(path):
    assert mentions(load(path), "SUTRA_SLOW") == []


# ---------------------------------------------------------------- the rules themselves, on bad workflows

@pytest.mark.parametrize("uses", [
    "actions/checkout@v4", "actions/checkout@v4.1.7", "actions/checkout@4", "astral-sh/setup-uv@v5", "owner/repo/path/x@v1.2",
    "actions/checkout@" + "a" * 40, "./.github/actions/mine", "org/repo/.github/workflows/w.yml@v2",
])
def test_pinned_references_are_accepted(uses):
    assert unpinned(uses) is None


@pytest.mark.parametrize("uses,why", [
    ("actions/checkout@main", "@main"), ("actions/checkout@master", "@master"), ("actions/checkout@latest", "@latest"),
    ("actions/checkout@HEAD", "@HEAD"), ("actions/checkout@release/v1", "@release/v1"), ("actions/checkout@v4-beta", "@v4-beta"),
    ("actions/checkout@develop", "@develop"), ("actions/checkout@" + "a" * 7, "@aaaaaaa"), ("actions/checkout@", "@"),
    ("actions/checkout@v", "@v"), ("actions/checkout@v4.1.7.2", "@v4.1.7.2"), ("actions/checkout", "no @ref"),
    ("docker://alpine:3.20", "docker"),
])
def test_unpinned_references_are_refused(uses, why):
    assert why in unpinned(uses)


def test_the_pin_rule_reaches_job_level_and_step_level_uses():
    wf = {"jobs": {"a": {"uses": "org/repo/.github/workflows/w.yml@main"}, "b": {"steps": [{"uses": "x/y@v1"}, {"uses": "x/z@main"}]}}}
    assert list(all_uses(wf)) == [("jobs.a", "org/repo/.github/workflows/w.yml@main"), ("jobs.b.steps[0]", "x/y@v1"),
                                  ("jobs.b.steps[1]", "x/z@main")]


@pytest.mark.parametrize("value,expected", [("push", {"push": None}), (["push", "pull_request"], {"push": None, "pull_request": None}),
                                            ({"push": {"branches": ["main"]}}, {"push": {"branches": ["main"]}})])
def test_triggers_reads_on_under_the_yaml_1_1_boolean_key(value, expected):
    assert triggers({True: value}) == expected
    assert triggers({"on": value}) == expected


@pytest.mark.parametrize("step", [
    {"run": 'echo "${{ secrets.TOKEN }}"'},
    {"run": 'echo "$TOKEN"', "env": {"TOKEN": "${{ secrets.TOKEN }}"}},
    {"run": "echo ${TOKEN}", "env": {"TOKEN": "${{ secrets.TOKEN }}"}},
    {"run": 'echo "$TOKEN" | base64', "env": {"TOKEN": "${{ secrets.TOKEN }}"}},                  # encoded is still printed
    {"run": 'printf "%s" "$GH_TOKEN"', "env": {"GH_TOKEN": "${{ github.token }}"}},
    {"run": 'echo "token is $GH_TOKEN" \\\n  done', "env": {"GH_TOKEN": "${{ github.token }}"}},
    {"run": 'echo start \\\n  "$KEY"', "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "cat <<EOF\n$KEY\nEOF", "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "set -x\ncurl x", "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "set -euxo pipefail\ncurl x", "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "bash -x script.sh", "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "printenv", "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "env | sort", "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "env", "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "export -p", "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": "set -o xtrace", "env": {"KEY": "${{ secrets.KEY }}"}},
])
def test_a_step_that_leaks_a_secret_is_found(step):
    assert secret_leaks(synthetic(step)), step


@pytest.mark.parametrize("script,expected", [
    ("a\nb", ["a", "b"]),
    ("a \\\n  b\nc", ["a    b", "c"]),
    ("cat <<EOF\nx\ny\nEOF\nnext", ["cat <<EOF x y", "next"]),
    ("cat <<'EOF'\n$K\nEOF\nnext", ["cat <<'EOF' $K", "next"]),
    ('cat <<-"END"\n$K\n  END\nnext', ['cat <<-"END" $K', "next"]),
    ("cat <<EOF\nnever closed", ["cat <<EOF never closed"]),
    ("", []),
])
def test_logical_lines_follow_the_shell(script, expected):
    assert logical_lines(script) == expected


def test_a_secret_held_by_the_job_or_the_workflow_is_watched_too():
    step = {"run": 'echo "$KEY"'}
    assert secret_leaks(synthetic(step, job_env={"KEY": "${{ secrets.KEY }}"}))
    assert secret_leaks(synthetic(step, env={"KEY": "${{ secrets.KEY }}"}))


@pytest.mark.parametrize("step", [
    {"run": "echo hello"},
    {"run": 'echo "$HOME"', "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": 'echo "$KEYBOARD"', "env": {"KEY": "${{ secrets.KEY }}"}},                           # another variable, same prefix
    {"run": 'printf "%s" "$KEY" | base64 --decode > "$RUNNER_TEMP/k.p12"', "env": {"KEY": "${{ secrets.KEY }}"}},
    {"run": 'gh release download "$TAG"', "env": {"GH_TOKEN": "${{ github.token }}", "TAG": "v1"}},
    {"run": "set -euo pipefail\ngh release view x", "env": {"GH_TOKEN": "${{ github.token }}"}},
    {"run": "set -x\nls", "env": {"PLAIN": "value"}},                                           # tracing without a secret in reach
    {"run": "env | sort"},                                                                       # no secret in reach
    {"run": 'echo "$NAME"', "env": {"NAME": "${{ matrix.name }}"}},
    {"uses": "actions/checkout@v4"},
])
def test_a_step_that_keeps_its_secret_is_not_flagged(step):
    assert secret_leaks(synthetic(step)) == []


@pytest.mark.parametrize("script", [
    "echo ${{ github.event.pull_request.title }}", "echo ${{ github.head_ref }}", "echo ${{ github.ref_name }}",
    "echo ${{ inputs.tag }}", "echo ${{ inputs.tag || github.ref_name }}", "echo ${{ github.event.inputs.tag }}",
    "echo ${{ secrets.X }}", "echo ${{ vars.X }}", "echo ${{ github.actor }}", "echo ${{ github }}",
    "echo ${{ format('{0}', github.ref) }}", "echo ${{ matrix.os }} ${{ github.sha }}", "echo ${{ contains(inputs.tag, 'x') }}",
    "echo ${{\n  github.ref_name }}",
])
def test_attacker_chosen_text_in_a_script_is_found(script):
    assert untrusted_in_run(synthetic({"run": script})), script


@pytest.mark.parametrize("script", [
    "echo ${{ matrix.os }}", "echo ${{ runner.temp }}", "echo ${{ env.X }}", "echo ${{ steps.a.outputs.wheel }}",
    "echo ${{ needs.build.outputs.v }}", "echo ${{ strategy.job-index }}", "echo ${{ job.status }}",
    "echo ${{ contains(matrix.os, 'ubuntu') }}", "echo ${{ format('{0}-{1}', matrix.os, matrix.python) }}",
    "echo ${{ matrix.os == 'macos-15' && 'a.b' || 'c.d' }}", "echo ${{ true }}", "echo plain text", 'echo "$TAG"',
])
def test_safe_contexts_in_a_script_are_not_flagged(script):
    assert untrusted_in_run(synthetic({"run": script})) == []


@pytest.mark.parametrize("perms,expected", [
    ({"contents": "read"}, []),
    ({"contents": "write", "pull-requests": "none"}, []),
    (None, ["no top-level permissions table"]),
    ({}, ["no top-level permissions table"]),
    ("read-all", ["no top-level permissions table"]),
    ({"contents": "reed"}, ["contents: 'reed' is not read, write or none"]),
    ({"contents": True}, ["contents: True is not read, write or none"]),
])
def test_the_permissions_rule(perms, expected):
    wf = {"jobs": {}}
    if perms is not None:
        wf["permissions"] = perms
    assert permission_problems(wf) == expected


def test_a_release_upload_without_write_permission_is_found():
    upload = {"uses": "softprops/action-gh-release@v2"}
    assert cannot_write_release(synthetic(upload, permissions={"contents": "read"})) == ["j"]
    assert cannot_write_release(synthetic(upload)) == ["j"]                          # no permissions at all
    assert cannot_write_release(synthetic(upload, permissions={"contents": "write"})) == []
    assert cannot_write_release(synthetic(upload, permissions={"contents": "read"}, job_permissions={"contents": "write"})) == []
    assert cannot_write_release(synthetic(upload, permissions={"contents": "write"}, job_permissions={"contents": "read"})) == ["j"]
    assert cannot_write_release(synthetic({"uses": "actions/checkout@v4"}, permissions={"contents": "read"})) == []


def test_mentions_finds_a_name_in_env_keys_and_scripts_only_as_a_whole_word():
    wf = synthetic({"run": "SUTRA_LIVE=1 pytest", "env": {"SUTRA_BROWSER": "1"}}, env={"SUTRA_LIVE": "1"}, job_env={"OTHER": "x"})
    assert mentions(wf, "SUTRA_LIVE") == ["env", "jobs.j.steps[0].run"]
    assert mentions(wf, "SUTRA_BROWSER") == ["jobs.j.steps[0].env"]
    assert mentions(wf, "SUTRA") == [] and mentions(wf, "SUTRA_LIVE_X") == []


# ---------------------------------------------------------------- ci.yml

@pytest.fixture(scope="module")
def ci():
    return named("ci.yml")


# mutation: delete the pull_request trigger from sutra-pro-ci.yml -> this test goes red
def test_ci_is_named_ci_and_runs_on_every_push_and_pull_request_of_this_folder_and_on_manual_dispatch(ci):
    assert ci["name"] == "sutra-pro-ci"
    on = triggers(ci)
    assert set(on) == {"push", "pull_request", "workflow_dispatch"}
    paths = ["sutra-pro/**", ".github/workflows/sutra-pro-ci.yml"]
    assert on["push"] == {"branches": ["**"], "paths": paths}, "release.py waits for a push run on the release branch"
    assert on["pull_request"] == {"paths": paths}
    assert on["workflow_dispatch"] is None, "a manual run takes no input: the `slow` input switched on a job that no longer exists"


def test_ci_reads_the_repository_and_cancels_superseded_runs(ci):
    assert ci["permissions"] == {"contents": "read"}
    assert ci["concurrency"] == {"group": "sutra-pro-ci-${{ github.ref }}", "cancel-in-progress": True}


# mutation: change the backend-smoke timeout-minutes from 30 to 25 (or the layout one from 15 to 20, or remove the engine or windows-sandbox job) -> this test goes red
def test_ci_has_the_jobs_backend_smoke_engine_webui_layout_e2e_desktop_package_and_windows_sandbox_with_their_time_limits(ci):
    assert list(ci["jobs"]) == ["backend-smoke", "engine", "webui", "layout", "e2e", "desktop", "package", "windows-sandbox"]
    assert {job_id: job["timeout-minutes"] for job_id, job in ci["jobs"].items()} == \
        {"backend-smoke": 30, "engine": 20, "webui": 15, "layout": 15, "e2e": 20, "desktop": 20, "package": 20, "windows-sandbox": 20}


# mutation: put the "Layout audit" step back into the webui job (or drop a step from it) -> this test goes red
def test_ci_webui_job_type_checks_tests_and_builds_and_leaves_the_layout_audit_to_its_own_job(ci):
    job = ci["jobs"]["webui"]
    assert job["runs-on"] == "ubuntu-latest"
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22"
    runs = [step["run"] for step in steps_of(job) if "run" in step]
    assert runs == ["npm ci --no-audit --no-fund", "npx tsc --noEmit", "npx vitest run", "npm run build"]
    assert all(step["working-directory"] == "sutra-pro/webui" for step in steps_of(job) if "run" in step)
    assert not [where for where, text in env_names_and_scripts(ci) if where.startswith("jobs.webui") and "LAYOUT" in text], "the layout audit is the layout job's"


# mutation: change the D530 in the comment above the webui job back to D517 -> this test goes red
def test_ci_comment_cites_the_stack_rule_decision_d530_not_d517():
    text = (WORKFLOWS / "sutra-pro-ci.yml").read_text()
    assert "(D530 stack rule: the UI is React + Three.js, never native HTML)" in text
    assert "D517" not in text, "D517 is not the stack rule"


# ---- the layout audit as a matrix job (D568)

LAYOUT_DIR = ROOT / "webui" / "scripts" / "layout"


# mutation: drop `dark` from the matrix's theme list (or fail-fast: true) -> this test goes red
def test_ci_layout_is_a_matrix_of_state_x_theme_cells_each_with_its_own_name_and_limit(ci):
    job = ci["jobs"]["layout"]
    assert job["name"] == "layout (${{ matrix.state }}/${{ matrix.theme }})"
    assert job["runs-on"] == "ubuntu-latest" and job["timeout-minutes"] == 15
    assert job["strategy"] == {"fail-fast": False, "matrix": {"state": ["full", "empty"], "theme": ["dark", "light"]}}, "every cell reports; any cell fails the job"
    assert "continue-on-error" not in job and not any("continue-on-error" in step for step in steps_of(job)), "a failing cell must fail the workflow"
    assert "needs" not in job, "the cells run beside the webui job, not after it"


# mutation: remove LAYOUT_THEMES or LAYOUT_FAIL_ON_WARNING from the audit step's env -> this test goes red
def test_ci_layout_cell_builds_proves_the_rules_and_audits_its_own_state_and_theme_failing_on_any_warning(ci):
    job = ci["jobs"]["layout"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22" and node["with"]["cache-dependency-path"] == "sutra-pro/webui/package-lock.json"
    runs = [step["run"] for step in steps_of(job) if "run" in step]
    assert runs == ["npm ci --no-audit --no-fund", "npm run build", "npm run test:layout:selftest", "node scripts/layout/run-parallel.mjs"]
    assert all(step["working-directory"] == "sutra-pro/webui" for step in steps_of(job) if "run" in step)
    selftest = next(step for step in steps_of(job) if step.get("run") == "npm run test:layout:selftest")
    assert selftest["env"] == {"LAYOUT_REQUIRE": "1", "LAYOUT_NO_SANDBOX": "1"}
    audit = next(step for step in steps_of(job) if step.get("run") == "node scripts/layout/run-parallel.mjs")
    assert audit["env"] == {"LAYOUT_STATE": "${{ matrix.state }}", "LAYOUT_THEMES": "${{ matrix.theme }}", "LAYOUT_REQUIRE": "1",
                            "LAYOUT_NO_SANDBOX": "1", "LAYOUT_FAIL_ON_WARNING": "1"}, "no Chrome, a finding or a warning must fail the cell"
    assert "--state" not in audit["run"], "a --state argument would beat LAYOUT_STATE and every cell would audit the same state"


# mutation: change the report artifact's name to a constant (every cell would overwrite one name) -> this test goes red
def test_ci_layout_keeps_each_failing_cells_report_under_its_own_name(ci):
    (upload,) = action_steps(ci["jobs"]["layout"], "actions/upload-artifact@")
    assert upload["if"] == "failure()"
    assert upload["with"] == {"name": "layout-report-${{ matrix.state }}-${{ matrix.theme }}", "path": "sutra-pro/webui/.layout",
                              "if-no-files-found": "ignore", "retention-days": 7}


def node_plan(states):
    """The shards the layout runner itself plans for `states` (webui/scripts/layout/shards.mjs over config.mjs), as `state/theme` labels."""
    code = ("import config from './config.mjs'; import { shardPlan, shardLabel } from './shards.mjs';"
            "console.log(JSON.stringify(shardPlan({ states: process.argv[1].split(','), themes: config.themes, baselineEntries: 0 }).map(shardLabel)))")
    done = subprocess.run(["node", "--input-type=module", "-e", code, ",".join(states)], cwd=LAYOUT_DIR, capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


# mutation: add `partial` to the matrix's state list, or drop `empty` from it -> this test goes red
@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed: the runner's planner cannot be asked")
def test_ci_layout_cells_are_exactly_the_shards_npm_run_test_layout_plans(ci):
    script = json.loads((ROOT / "webui" / "package.json").read_text())["scripts"]["test:layout"]
    (states,) = re.findall(r"--state=(\S+)", script)
    matrix = ci["jobs"]["layout"]["strategy"]["matrix"]
    cells = sorted(f"{state}/{theme}" for state in matrix["state"] for theme in matrix["theme"])
    assert cells == sorted(node_plan(states.split(","))), "the job audits the pages one `npm run test:layout` audits: no more, no fewer"


# mutation: add one entry to webui/scripts/layout/baseline.json -> this test goes red
def test_the_matrix_split_holds_only_while_the_layout_baseline_is_empty():
    assert json.loads((LAYOUT_DIR / "baseline.json").read_text()) == [], \
        "with baseline entries the runner audits ONE process (an entry would look stale in a cell that never visits its page): the layout job must then not be a matrix"


# mutation: add a job named evidence to sutra-pro-ci.yml -> this test goes red
def test_ci_no_longer_has_the_sharded_test_job_or_the_evidence_job(ci):
    # both were removed on purpose (see the header of sutra-pro-ci.yml); nothing of them may linger in the file
    assert "test" not in ci["jobs"] and "evidence" not in ci["jobs"]
    text = "\n".join(strings(ci))        # the parsed workflow: the header comment explains the removal and may name these
    for gone in ("SUTRA_EVIDENCE", "release_evidence", "scripts/gate.sh", "download-artifact", "inputs.slow"):
        assert gone not in text, f"{gone} belongs to the removed test/evidence jobs"
    # SUTRA_SHARD_* and matrix.shard were theirs too, until D582: the `engine` job splits tests/engine by test file with the same two variables, and
    # only it may (the shard test below pins how); no other job reads a shard
    shard_users = {job_id for job_id, job in ci["jobs"].items() if "SUTRA_SHARD" in "\n".join(strings(job)) or "matrix.shard" in "\n".join(strings(job))}
    assert shard_users <= {"engine"}, f"{shard_users - {'engine'}} reads a shard: only the engine job is split"


# mutation: change --reruns 2 to --reruns 3 in the job env -> this test goes red
def test_ci_backend_smoke_runs_on_ubuntu_with_uv_and_node_22_and_the_retry_and_timeout_options(ci):
    job = ci["jobs"]["backend-smoke"]
    assert job["runs-on"] == "ubuntu-latest" and "strategy" not in job, "one unsharded job on one system"
    assert job["env"] == {"PYTEST_ADDOPTS": "--timeout=180 -rfE --durations=15 --reruns 2 --reruns-delay 3"}
    assert [s["uses"] for s in steps_of(job) if "uses" in s] == ["actions/checkout@v4", "astral-sh/setup-uv@v5", "actions/setup-node@v4"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22"      # the bundled srt needs Node 22.12 or newer (D462)
    (uv,) = action_steps(job, "astral-sh/setup-uv@")
    assert uv["with"]["enable-cache"] is True


# mutation: add continue-on-error: true to the smoke step -> this test goes red
def test_ci_backend_smoke_installs_the_project_then_runs_the_smoke_script_unconditionally(ci):
    job = ci["jobs"]["backend-smoke"]
    assert commands(job) == ["uv venv .venv --python 3.11", 'uv pip install -e ".[dev]"', "scripts/backend_smoke.sh"]
    last = steps_of(job)[-1]
    assert last["run"] == "scripts/backend_smoke.sh" and "if" not in last and "continue-on-error" not in last, "a red smoke run must fail the job"
    assert "continue-on-error" not in job


# ---- the engine suite in four shards (D582)

ENGINE_OPTS = "--timeout=180 -rfE --durations=15 --reruns 2 --reruns-delay 3"


# mutation: change the matrix to [1, 2, 3] or SUTRA_SHARD_TOTAL to "3", or set fail-fast true -> this test goes red
def test_ci_engine_is_four_shards_of_tests_engine_each_on_its_own_runner_and_every_shard_reports(ci):
    job = ci["jobs"]["engine"]
    assert job["runs-on"] == "ubuntu-latest" and job["name"] == "engine (shard ${{ matrix.shard }} of 4)"
    assert job["strategy"] == {"fail-fast": False, "matrix": {"shard": [1, 2, 3, 4]}}, "four shards, all of them reported (fail-fast off)"
    assert job["env"] == {"PYTEST_ADDOPTS": ENGINE_OPTS, "SUTRA_SHARD_TOTAL": "4", "SUTRA_SHARD_INDEX": "${{ matrix.shard }}"}
    assert job["env"]["PYTEST_ADDOPTS"] == ci["jobs"]["backend-smoke"]["env"]["PYTEST_ADDOPTS"], "the same hang limit and retry as the smoke gate"


# mutation: drop --engine from the last step, or add continue-on-error: true to it -> this test goes red
def test_ci_engine_installs_the_project_then_runs_the_engine_suite_unconditionally(ci):
    job = ci["jobs"]["engine"]
    assert [s["uses"] for s in steps_of(job) if "uses" in s] == ["actions/checkout@v4", "astral-sh/setup-uv@v5", "actions/setup-node@v4"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22"      # the bundled srt needs Node 22.12 or newer (D462): the engine tests start it
    assert commands(job) == ["uv venv .venv --python 3.11", 'uv pip install -e ".[dev]"', "scripts/backend_smoke.sh --engine"]
    last = steps_of(job)[-1]
    assert "if" not in last and "continue-on-error" not in last and "continue-on-error" not in job, "a red shard must fail the job"


# mutation: change the shard split in tests/conftest.py to keep the first shard twice, or leave a file out of every shard -> this test goes red
def test_the_four_shards_run_every_file_of_tests_engine_exactly_once():
    import importlib.util
    spec = importlib.util.spec_from_file_location("suite_conftest", ROOT / "tests" / "conftest.py")
    conftest = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(conftest)
    counts = {}
    for path in sorted((ROOT / "tests" / "engine").glob("test_*.py")):      # the collected unit of the split is a file; a count per file is enough to place it
        counts[f"tests/engine/{path.name}"] = max(1, len(re.findall(r"(?m)^(?:async )?def test_", path.read_text(encoding="utf-8"))))
    assert len(counts) > 50, "the folder was not read"
    owner = conftest.shard_of_files(counts, 4)
    assert set(owner) == set(counts) and set(owner.values()) == {0, 1, 2, 3}, "every file goes to a shard, and no shard is empty"


# mutation: add `tests/engine` to the ARGS of the smoke gate (it would then run unsharded in the 30-minute job), or drop the --engine branch -> this test goes red
def test_the_smoke_script_runs_tests_engine_only_with_the_engine_flag_and_the_reduced_gate_never_does():
    text = (ROOT / "scripts" / "backend_smoke.sh").read_text()
    code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))
    assert 'if [ "${1:-}" = "--engine" ]; then' in code and "ENGINE_ARGS=(tests/engine)" in code
    reduced = code.split("TOP_LEVEL=", 1)[1]      # everything after the engine branch: the reduced gate
    assert "tests/engine" not in reduced, "tests/engine runs in the engine job's four shards, never in the unsharded smoke job"
    for where in (ROOT / "scripts" / "backend_smoke.sh", WORKFLOWS / "sutra-pro-ci.yml", ROOT / "docs" / "RELEASE.md"):
        assert "rather than red" not in where.read_text(), f"{where.name}: the suite is green and gated, so 'slow rather than red' is wrong (D582)"


# ---- the real-server end-to-end gate (D568)

def e2e_start(ci):
    return next(step for step in steps_of(ci["jobs"]["e2e"]) if step.get("name") == "Start the real server and seed one team")


# mutation: reorder the steps (the test before the start) or drop the Build step -> this test goes red
def test_ci_e2e_builds_the_app_starts_the_server_runs_the_gate_shows_the_log_and_always_stops_the_server(ci):
    job = ci["jobs"]["e2e"]
    assert job["runs-on"] == "ubuntu-latest" and job["timeout-minutes"] == 20 and "strategy" not in job and "needs" not in job
    assert [s["uses"] for s in steps_of(job) if "uses" in s] == ["actions/checkout@v4", "astral-sh/setup-uv@v5", "actions/setup-node@v4"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22", "the bundled srt needs Node 22.12 or newer (D462) and the app is built with it"
    assert [(step["name"], step.get("run"), step.get("working-directory")) for step in steps_of(job) if "run" in step] == [
        ("Create the virtual environment (scripts/run.sh and scripts/py need it)", "uv venv .venv --python 3.11", None),
        ("Install the project", "uv pip install -e .", None),
        ("Install the webui's packages", "npm ci --no-audit --no-fund", "sutra-pro/webui"),
        ("Build (the server serves webui/dist)", "npm run build", "sutra-pro/webui"),
        ("Start the real server and seed one team", e2e_start(ci)["run"], None),
        ("Run the end-to-end gate (reads only)", "npm run test:e2e", "sutra-pro/webui"),
        ("Show the server's log", 'tail -n 80 "$RUNNER_TEMP/e2e-server.log" || true', None),
        ("Stop the server", steps_of(job)[-1]["run"], None),
    ]
    log, stop = steps_of(job)[-2:]
    assert log["if"] == "failure()" and stop["if"] == "always()", "the log only when something failed, the stop always"
    gate = next(step for step in steps_of(job) if step.get("run") == "npm run test:e2e")
    assert "if" not in gate and "continue-on-error" not in gate and "env" not in gate, "E2E_BASE comes from the start step through $GITHUB_ENV"


# mutation: drop SUTRA_OFFLINE (or SUTRA_RECIPES_V1) from the start step's env, or change a flag to "0" -> this test goes red
def test_ci_e2e_server_runs_offline_with_the_flags_the_desktop_app_sets_on_a_throwaway_data_folder(ci):
    step = e2e_start(ci)
    assert step["env"] == {
        "SUTRA_DATA_DIR": "${{ runner.temp }}/e2e-data", "SUTRA_TOKEN": "e2e-token-0123456789", "SUTRA_WEBUI": "1", "SUTRA_VAULT_V1": "1",
        "SUTRA_NODES_V1": "1", "SUTRA_WORK_V1": "1", "SUTRA_RECIPES_V1": "1", "SUTRA_OFFLINE": "1",
    }
    # the same five switches desktop/src/main.js turns on when it bundles the React app
    main = (ROOT / "desktop" / "src" / "main.js").read_text()
    for name in ("SUTRA_WEBUI", "SUTRA_VAULT_V1", "SUTRA_NODES_V1", "SUTRA_WORK_V1", "SUTRA_RECIPES_V1"):
        assert f"serverEnv.{name} = '1'" in main and step["env"][name] == "1", name
    assert 16 <= len(step["env"]["SUTRA_TOKEN"]) <= 200, "the server refuses a shorter token and never starts"


# mutation: change `--port "$port"` to a fixed port, or drop --no-browser, or the health wait -> this test goes red
def test_ci_e2e_start_step_takes_a_free_port_waits_for_health_seeds_one_team_and_hands_the_base_on(ci):
    run = e2e_start(ci)["run"]
    assert run.index('mkdir -p -m 700 "$SUTRA_DATA_DIR"') < run.index("scripts/py -c 'import socket;") < run.index('scripts/run.sh --port "$port" --no-browser')
    assert 's.bind(("127.0.0.1", 0))' in run, "a free port, asked of the system"
    assert run.index('scripts/run.sh --port "$port" --no-browser > "$RUNNER_TEMP/e2e-server.log" 2>&1 &') < run.index('curl -fsS --max-time 2 "$base/api/health"')
    assert 'echo "$!" > "$RUNNER_TEMP/e2e-server.pid"' in run, "the stop step needs the pid"
    assert run.index('"$base/api/health"') < run.index('"$base/api/chart/changes"') < run.index('echo "E2E_BASE=$base" >> "$GITHUB_ENV"')
    assert 'base="http://127.0.0.1:$port"' in run and run.count("::error::") == 2, "an early exit and a late server both fail the step with a message"
    assert 'for _ in $(seq 1 120)' in run, "two minutes to start"
    assert run.startswith("set -euo pipefail")


def seed_body(ci):
    (body,) = re.findall(r"-d '(\{.*?\})' ", e2e_start(ci)["run"], re.S)
    return json.loads(body)


# mutation: change the seed's `kind` from add to anything else, or ask any other route in the start step -> this test goes red
def test_ci_e2e_only_reads_and_seeds_one_team_through_the_charts_write_route(ci):
    run = e2e_start(ci)["run"]
    assert sorted(set(re.findall(r"/api/[a-z/_-]+", run))) == ["/api/chart/changes", "/api/health"], "no run, no chat turn, no model call is asked for"
    assert run.count("-X POST") == 1 and run.index("-X POST") > run.index("/api/health"), "one write, after the server answered"
    assert '-H "X-Sutra-Token: $SUTRA_TOKEN"' in run
    body = seed_body(ci)
    assert body["kind"] == "add" and [op["node"]["name"] for op in body["ops"]] == ["sutra-pulse"] and body["ops"][0]["node"]["kind"] == "department"
    stop = steps_of(ci["jobs"]["e2e"])[-1]["run"]
    assert 'kill "$pid"' in stop and "kill -9" not in stop, "a plain SIGTERM; nothing is killed hard"


# mutation: change the seed's base_revision to 2 (the route answers 409 stale_chart) -> this test goes red
def test_the_seed_the_e2e_job_posts_is_accepted_by_the_real_route_and_starts_nothing(ci, tmp_path):
    """The workflow's own JSON, posted to the real app in process: 200, the team is on the chart, and no run was launched."""
    from fastapi.testclient import TestClient

    from sutra_app.config import Settings
    from sutra_app.main import create_app
    from sutra_app.orchestrator.testing.fake_engine import FakeLauncher
    from sutra_app.orchestrator.testing.scripted import ScriptedConnector

    token = e2e_start(ci)["env"]["SUTRA_TOKEN"]
    settings = Settings.load({}, data_dir=tmp_path / "data", token=token, env_file=tmp_path / "none.env", engine="fake", offline=True, watch_ms=20)
    launcher, connector = FakeLauncher(), ScriptedConnector()
    with TestClient(create_app(settings, connector=connector, launcher=launcher), base_url="http://127.0.0.1:8780") as client:
        answer = client.post("/api/chart/changes", json=seed_body(ci), headers={"X-Sutra-Token": token})
        assert answer.status_code == 200, answer.text
        assert "sutra-pulse" in [node["name"] for node in client.get("/api/chart").json()["nodes"]]
    assert not launcher.started and not connector.calls, "the seed starts no run and asks no model"


# mutation: change tests/test_*.py to tests/*.py in the script, or chmod -x it -> this test goes red
def test_the_smoke_script_exists_is_executable_and_uses_the_py_wrapper():
    script = ROOT / "scripts" / "backend_smoke.sh"
    assert script.is_file() and script.stat().st_mode & 0o111, "the job runs it by path"
    text = script.read_text()
    assert '"$HERE/scripts/py" -m pytest' in text and "set -euo pipefail" in text
    code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))      # the header comment names the pitfall
    assert "tests/test_*.py" in code and not re.search(r"tests/\*\.py", code), "tests/*.py would pull in tests/conftest.py (import file mismatch)"


def test_ci_desktop_tests_the_window_on_three_systems_without_downloading_electron(ci):
    job = ci["jobs"]["desktop"]
    assert job["runs-on"] == "${{ matrix.os }}"
    assert job["strategy"]["matrix"] == {"os": ["ubuntu-latest", "macos-15", "windows-latest"]} and job["strategy"]["fail-fast"] is False
    assert [s["uses"] for s in steps_of(job) if "uses" in s] == ["actions/checkout@v4", "actions/setup-node@v4"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22", "@electron/packager needs Node 22.12 or newer"
    runs = [(s["run"], s["working-directory"]) for s in steps_of(job) if "run" in s]
    assert runs == [("npm ci --ignore-scripts --no-audit --no-fund", "sutra-pro/desktop"), ("npm test", "sutra-pro/desktop")], \
        "--ignore-scripts keeps Electron's 100 MB download out of a job that never starts it"


STAGE_STEPS = ["npm ci --no-audit --no-fund", "npm run build", "scripts/py scripts/stage_webui.py"]


# mutation: move the "Stage the React app into the package" step after "Build the sdist and the wheel" (or delete it) -> this test goes red
def test_ci_package_builds_and_stages_the_react_app_then_builds_checks_installs_proves_and_keeps_the_distribution(ci):
    job = ci["jobs"]["package"]
    assert job["runs-on"] == "ubuntu-latest" and job["timeout-minutes"] == 20
    assert [s["uses"] for s in steps_of(job) if "uses" in s] == ["actions/checkout@v4", "astral-sh/setup-uv@v5", "actions/setup-node@v4", "actions/upload-artifact@v4"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22" and node["with"]["cache-dependency-path"] == "sutra-pro/webui/package-lock.json"
    run = commands(job)
    assert run[0] == "uv venv .venv --python 3.11"
    assert run[1:4] == STAGE_STEPS, "the app is built and staged into the package BEFORE the wheel is built from it"
    assert [step.get("working-directory") for step in steps_of(job) if step.get("run") in STAGE_STEPS[:2]] == ["sutra-pro/webui"] * 2
    assert run[4] == "uv build"
    assert run[5] == "scripts/py scripts/check_wheel.py dist/*.whl"
    install = run[6]
    assert 'uv venv "$RUNNER_TEMP/clean" --python 3.11' in install
    assert 'uv pip install --python "$RUNNER_TEMP/clean/bin/python" dist/*.whl' in install
    assert install.index("cd \"$RUNNER_TEMP\"") < install.index('"$RUNNER_TEMP/clean/bin/sutra-pro" --help'), "run it outside the checkout"
    assert run[7] == 'scripts/py scripts/prove_wheel_serves_react.py "$RUNNER_TEMP/clean/bin/sutra-pro"', "the INSTALLED wheel serves React by default"
    assert len(run) == 8
    (upload,) = action_steps(job, "actions/upload-artifact@")
    assert upload["with"]["path"] == "sutra-pro/dist/" and upload["with"]["name"] == "dist" and upload["with"]["if-no-files-found"] == "error"
    names = [step.get("name") for step in steps_of(job)]
    assert names.index("The installed wheel serves the React app by default") > names.index("Install the wheel in a clean environment and run it")
    assert names.index("The installed wheel serves the React app by default") < names.index("Keep the built distributions")


def test_ci_package_does_not_run_the_test_suites(ci):
    assert not any("pytest" in c or "gate.sh" in c for c in commands(ci["jobs"]["package"]))


# ---- the Windows sandbox on real Windows (D573)

WIN_PROVE = '.venv/Scripts/python.exe scripts/windows_sandbox_ci.py --out "$RUNNER_TEMP/windows-sandbox"'


# mutation: change a matrix label (or drop windows-11-arm), the timeout, fail-fast, or add continue-on-error to the job -> this test goes red
def test_ci_windows_sandbox_runs_on_both_hosted_windows_images_and_a_failure_in_one_does_not_hide_the_other(ci):
    job = ci["jobs"]["windows-sandbox"]
    assert job["name"] == "windows-sandbox (${{ matrix.os }})" and job["runs-on"] == "${{ matrix.os }}" and job["timeout-minutes"] == 20
    assert job["strategy"] == {"fail-fast": False, "matrix": {"os": ["windows-latest", "windows-11-arm"]}}
    assert job["env"] == {"PYTHONUTF8": "1"} and "needs" not in job and "if" not in job and "continue-on-error" not in job and "services" not in job
    assert "permissions" not in job, "the proof needs nothing but the checkout"


# mutation: reorder the steps, or add continue-on-error or an `if` to the proof step -> this test goes red
def test_ci_windows_sandbox_installs_the_project_then_runs_the_proof_unconditionally(ci):
    job = ci["jobs"]["windows-sandbox"]
    assert [s["uses"] for s in steps_of(job) if "uses" in s] == ["actions/checkout@v4", "astral-sh/setup-uv@v5", "actions/setup-node@v4", "actions/upload-artifact@v4"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22", "the bundled srt needs Node 22.12 or newer (D462)"
    assert [step["name"] for step in steps_of(job)] == [
        "Checkout", "Set up uv", "Set up Node", "Create the virtual environment", "Install the project", "Prove the sandbox on this Windows machine",
        "Stop what the job started", "Write the job summary", "Keep the results"]
    venv, install, prove = steps_of(job)[3:6]
    assert (venv["run"], install["run"], prove["run"]) == ("uv venv .venv --python 3.11", "uv pip install -e .", WIN_PROVE)
    assert venv["env"] == {"UV_PYTHON_INSTALL_DIR": "${{ runner.temp }}/uv-python"}, "uv's own Pythons must not go to the profile folder the sandbox account cannot read"
    assert not {"if", "continue-on-error", "env", "working-directory"} & set(prove), "a red proof must fail the job, and it runs from the product folder"


# mutation: drop `if: always()` from the summary, the stop step or the upload, or change the artifact's name or path -> this test goes red
def test_ci_windows_sandbox_stops_its_processes_writes_the_summary_and_uploads_the_results_whether_it_passed_or_not(ci):
    job = ci["jobs"]["windows-sandbox"]
    stop, summary, upload = steps_of(job)[-3:]
    assert stop["if"] == summary["if"] == upload["if"] == "always()"
    assert stop["shell"] == "pwsh" and "winci-std" in stop["run"] and "sutra_app --port" in stop["run"] and "Stop-Process -Force" in stop["run"]
    assert "$RUNNER_TEMP/windows-sandbox/summary.md" in summary["run"] and '>> "$GITHUB_STEP_SUMMARY"' in summary["run"]
    assert upload["with"] == {"name": "windows-sandbox-${{ matrix.os }}", "path": "${{ runner.temp }}/windows-sandbox", "if-no-files-found": "warn", "retention-days": 14}


# mutation: add a route that starts a run or a chat turn to scripts/windows_sandbox_ci.py, or `--online` to the check -> this test goes red
def test_the_windows_proof_asks_the_sandbox_routes_and_health_only_and_never_a_model():
    text = (ROOT / "scripts" / "windows_sandbox_ci.py").read_text(encoding="utf-8")
    assert sorted(set(re.findall(r'"(/api/[^"]*)"', text))) == ["/api/engine/sandbox", "/api/engine/sandbox/bypass", "/api/engine/sandbox/setup", "/api/engine/sandbox?fresh=1", "/api/health"]
    assert '"SUTRA_OFFLINE": "1"' in text, "no model: the throwaway server is offline"
    assert "--online" not in text, "the proof never asks an allowed host of the public internet"


# ---------------------------------------------------------------- vendor-check.yml (D588)

@pytest.fixture(scope="module")
def vendor():
    return named("vendor-check.yml")


# mutation: delete the pull_request trigger, add a schedule, or change a path of the filter -> this test goes red
def test_vendor_check_runs_on_every_push_and_pull_request_of_this_folder_and_by_hand(vendor):
    assert vendor["name"] == "sutra-pro-vendor-check"
    on = triggers(vendor)
    assert set(on) == {"push", "pull_request", "workflow_dispatch"}
    paths = ["sutra-pro/**", ".github/workflows/sutra-pro-vendor-check.yml"]
    assert on["push"] == {"branches": ["**"], "paths": paths}, "a drift can only come from a change in this folder (the vendored tree, the script that holds the pin)"
    assert on["pull_request"] == {"paths": paths}
    assert on["workflow_dispatch"] is None
    assert vendor["permissions"] == {"contents": "read"}
    assert vendor["concurrency"] == {"group": "sutra-pro-vendor-check-${{ github.ref }}", "cancel-in-progress": True}
    assert vendor["defaults"] == {"run": {"shell": "bash", "working-directory": "sutra-pro"}}


# mutation: drop `fetch-depth: 0`, drop --from-git or --check from the command, add continue-on-error to the step or the job, or add `|| true` or REPORT_ONLY -> this test goes red
def test_vendor_check_is_a_hard_gate_that_reads_the_whole_history_and_runs_the_script_from_git(vendor):
    assert list(vendor["jobs"]) == ["vendor-check"]
    job = vendor["jobs"]["vendor-check"]
    assert job["runs-on"] == "ubuntu-latest" and job["timeout-minutes"] == 10
    (checkout,) = action_steps(job, "actions/checkout@")
    assert checkout["with"] == {"fetch-depth": 0}, "git archive reads the pinned commit, far behind the tip: a shallow checkout would not have it"
    assert [s["uses"] for s in steps_of(job) if "uses" in s] == ["actions/checkout@v4", "astral-sh/setup-uv@v5"]
    assert len(commands(job)) == 3 and commands(job)[:2] == [
        "uv venv .venv --python 3.11",
        'set -o pipefail\nscripts/py scripts/vendor_j2.py --from-git --check 2>&1 | tee "$RUNNER_TEMP/vendor-check.txt"']
    check = steps_of(job)[3]
    assert check["name"] == "Check the vendored engine against its pin"
    assert not {"if", "continue-on-error", "env"} & set(check) and "continue-on-error" not in job, "a drift must fail the step and so the job"
    text = "\n".join(strings(vendor))
    for soft in ("REPORT_ONLY", "|| true", "set +e", "continue-on-error"):
        assert soft not in text, f"{soft!r}: the check is a gate, not a report"


# mutation: drop `if: always()` from the summary step, or let it run the script again -> this test goes red
def test_vendor_check_writes_the_report_into_the_job_summary_whether_it_passed_or_not(vendor):
    summary = steps_of(vendor["jobs"]["vendor-check"])[-1]
    assert summary["name"] == "Write the job summary" and summary["if"] == "always()"
    assert '>> "$GITHUB_STEP_SUMMARY"' in summary["run"] and "$RUNNER_TEMP/vendor-check.txt" in summary["run"]
    assert "vendor_j2" not in summary["run"], "the summary prints the report the check wrote; it does not check again"


# mutation: rename --from-git or --check in scripts/vendor_j2.py -> this test goes red
def test_vendor_check_uses_flags_the_script_has():
    done = subprocess.run([sys.executable, str(ROOT / "scripts" / "vendor_j2.py"), "--help"], capture_output=True, text=True, timeout=60)
    assert done.returncode == 0 and "--from-git" in done.stdout and "--check" in done.stdout


# the runners of every workflow are the hosted ones, never a machine of ours (D573)
HOSTED_RUNNERS ={"ubuntu-latest", "macos-15", "macos-15-intel", "windows-latest", "windows-11-arm"}


def runner_problems(wf):
    """Runner labels that are not on the vetted list: `self-hosted`, or a name this repository has not vetted. Reads every literal in `runs-on` and in a job's matrix."""
    found = []
    for job_id, job in wf["jobs"].items():
        for text in strings([job.get("runs-on"), (job.get("strategy") or {}).get("matrix")]):
            if "self-hosted" in text:
                found.append(f"jobs.{job_id}: {text}")
            for label in re.findall(r"\b((?:ubuntu|macos|windows)-[\w.]+(?:-[\w.]+)*)\b", text):
                if label not in HOSTED_RUNNERS:
                    found.append(f"jobs.{job_id}: {label} is not a vetted hosted runner")
    return found


# mutation: add `self-hosted` (or an unvetted label such as windows-2022) to a runs-on or a matrix -> this test goes red
@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_no_workflow_uses_a_self_hosted_runner_or_a_label_nobody_vetted(path):
    assert runner_problems(load(path)) == []


@pytest.mark.parametrize("runs_on,matrix,expected", [
    ("self-hosted", None, 1), (["self-hosted", "windows"], None, 1), ("windows-2022-custom", None, 1), ("${{ matrix.os }}", {"os": ["windows-latest", "windows-2019"]}, 1),
    ("${{ matrix.os }}", {"os": ["windows-latest", "windows-11-arm"]}, 0), ("ubuntu-latest", None, 0), ("${{ inputs.runner || 'macos-15' }}", None, 0),
    ("${{ inputs.runner || 'macos-99' }}", None, 1),
])
def test_the_runner_rule_finds_a_self_hosted_or_unvetted_label(runs_on, matrix, expected):
    job = {"runs-on": runs_on, "steps": [{"run": "x"}]}
    if matrix:
        job["strategy"] = {"matrix": matrix}
    assert len(runner_problems({"jobs": {"j": job}})) == expected


# ---------------------------------------------------------------- release-wheel.yml

@pytest.fixture(scope="module")
def rel():
    return named("release-wheel.yml")


def test_release_wheel_triggers_on_v_tags_and_manual_dispatch_with_a_tag_input(rel):
    assert rel["name"] == "sutra-pro-release-wheel"
    on = triggers(rel)
    assert set(on) == {"push", "workflow_dispatch"}
    assert on["push"] == {"tags": ["sutra-pro-v*"]}, "tags only: a branch push must not release; and never `v*`, which is the old product's (D100)"
    tag = on["workflow_dispatch"]["inputs"]["tag"]
    assert tag["required"] is True and "already exist" in tag["description"]
    assert list(on["workflow_dispatch"]["inputs"]) == ["tag"]


def test_the_tag_filter_matches_release_tags_and_not_other_names(rel):
    pattern = triggers(rel)["push"]["tags"][0]
    for tag in ("sutra-pro-v0.1.0", "sutra-pro-v1.2.3-beta.1", "sutra-pro-v10.0.0"):
        assert fnmatch.fnmatchcase(tag, pattern), tag
    for tag in ("0.1.0", "release-0.1.0", "V0.1.0", "x", "v0.1.0", "v2.307.1-desktop", "v2.307.1-beta.1-desktop", "sutra-pro-0.1.0"):
        assert not fnmatch.fnmatchcase(tag, pattern), tag


def test_release_wheel_defaults_to_read_only_and_never_cancels_a_release_in_flight(rel):
    assert rel["permissions"] == {"contents": "read"}
    assert rel["concurrency"] == {"group": "sutra-pro-release-wheel-${{ inputs.tag || github.ref_name }}", "cancel-in-progress": False}


def test_release_wheel_has_the_jobs_guard_build_verify_in_that_order_with_time_limits(rel):
    assert list(rel["jobs"]) == ["guard", "build", "verify"]
    for job in rel["jobs"].values():
        assert isinstance(job["timeout-minutes"], int) and 0 < job["timeout-minutes"] <= 30


def test_the_guard_is_first_runs_on_ubuntu_and_everything_else_waits_for_it(rel):
    jobs = rel["jobs"]
    assert list(jobs)[0] == "guard" and not needs_of(jobs["guard"])
    assert jobs["guard"]["runs-on"] == "ubuntu-latest"
    for job_id in ("build", "verify"):
        assert "guard" in needs_closure(rel, job_id), f"{job_id} can run before the guard has passed"
    assert needs_of(jobs["build"]) == ["guard"]
    assert sorted(needs_of(jobs["verify"])) == ["build", "guard"]


def test_the_guard_runs_check_release_tag_on_the_tag_through_env(rel):
    steps = [s for s in steps_of(rel["jobs"]["guard"]) if "check_release_tag.py" in s.get("run", "")]
    assert len(steps) == 1
    (step,) = steps
    assert step["env"] == {"TAG": "${{ inputs.tag || github.ref_name }}"}
    assert step["run"].strip() == 'scripts/py scripts/check_release_tag.py "$TAG" --github-output "$GITHUB_OUTPUT"'
    assert "if" not in step, "the guard must run on pushes and on dispatches alike"


def test_the_guard_checks_the_format_before_it_prints_or_queries_a_dispatched_tag(rel):
    steps = steps_of(rel["jobs"]["guard"])
    order = [i for i, s in enumerate(steps) if "check_release_tag.py" in s.get("run", "")]
    exists = [i for i, s in enumerate(steps) if "ls-remote" in s.get("run", "")]
    assert len(order) == 1 and len(exists) == 1 and order[0] < exists[0]
    step = steps[exists[0]]
    assert step["if"] == "github.event_name == 'workflow_dispatch'"
    assert step["env"] == {"TAG": "${{ inputs.tag }}"}
    assert 'git ls-remote --exit-code --tags origin "refs/tags/$TAG"' in step["run"]


def test_the_guard_sets_up_the_python_that_scripts_py_needs(rel):
    run = commands(rel["jobs"]["guard"])
    assert run[0] == "uv venv .venv --python 3.11"
    assert [s["uses"] for s in steps_of(rel["jobs"]["guard"]) if "uses" in s] == ["actions/checkout@v4", "astral-sh/setup-uv@v5"]


def test_only_the_build_job_can_write(rel):
    assert "permissions" not in rel["jobs"]["guard"] and "permissions" not in rel["jobs"]["verify"]
    assert rel["jobs"]["build"]["permissions"] == {"contents": "write"}


def test_the_build_builds_checks_the_wheel_and_writes_a_checksum_for_each_asset(rel):
    job = rel["jobs"]["build"]
    assert job["runs-on"] == "ubuntu-latest"
    run = commands(job)
    assert run[:6] == ["uv venv .venv --python 3.11", *STAGE_STEPS, "uv build", "scripts/py scripts/check_wheel.py dist/*.whl"]
    assert "prove_wheel_serves_react.py" in run[6]
    stage = run[7]
    assert 'shasum -a 256 "$asset" > "$asset.sha256"' in stage
    assert 'for asset in "$wheel" sutra_pro-py3-none-any.whl; do' in stage, "one checksum for the versioned wheel and one for the alias"
    assert 'cp "dist/$wheel" "release/$wheel"' in stage and 'cp "dist/$wheel" release/sutra_pro-py3-none-any.whl' in stage
    assert "exactly one wheel" in stage
    assert stage.index("shopt -s nullglob") < stage.index("wheels=(dist/*.whl)"), "an unmatched glob must count as zero, not as one"
    assert '[ "${#wheels[@]}" -eq 1 ]' in stage, "exactly one wheel, not at least one"


def test_the_build_checks_the_wheel_name_against_the_tag_through_env(rel):
    stage = next(s for s in steps_of(rel["jobs"]["build"]) if s.get("id") == "assets")
    assert stage["env"] == {"TAG": "${{ inputs.tag || github.ref_name }}"}
    assert 'want="${TAG#sutra-pro-v}"' in stage["run"] and 'want="${want%-beta.*}"' in stage["run"]
    assert '"sutra_pro-$want-py3-none-any.whl"' in stage["run"]


def test_the_build_checks_the_wheel_before_it_names_or_uploads_anything(rel):
    run = [s.get("run", s.get("uses")) for s in steps_of(rel["jobs"]["build"])]
    positions = {key: next(i for i, text in enumerate(run) if key in text)
                 for key in ("stage_webui.py", "uv build", "check_wheel.py", "prove_wheel_serves_react.py", "shasum", "softprops/action-gh-release")}
    assert list(positions.values()) == sorted(positions.values()), positions
    assert len(set(positions.values())) == len(positions)


# mutation: delete the prove_wheel_serves_react.py line from the build job's "The wheel serves the React app by default" step -> this test goes red
def test_the_build_proves_the_wheel_serves_the_react_app_by_default_before_it_is_named(rel):
    job = rel["jobs"]["build"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22" and node["with"]["cache-dependency-path"] == "sutra-pro/webui/package-lock.json"
    assert [step.get("working-directory") for step in steps_of(job) if step.get("run") in STAGE_STEPS[:2]] == ["sutra-pro/webui"] * 2
    step = next(s for s in steps_of(job) if s.get("name") == "The wheel serves the React app by default")
    assert step["run"].index("uv pip install --python \"$RUNNER_TEMP/clean/bin/python\" dist/*.whl") < step["run"].index(
        'scripts/py scripts/prove_wheel_serves_react.py "$RUNNER_TEMP/clean/bin/sutra-pro"')
    assert "env" not in step and "if" not in step and "continue-on-error" not in step, "a wheel that does not serve React is never released"


@pytest.mark.parametrize("name", ["release-macos.yml", "release-windows.yml"])
# mutation: delete the "Build the React app and stage it into the package" step from either workflow -> this test goes red for it
def test_the_desktop_release_wheels_carry_the_react_app_too(name):
    """check_wheel.py now fails a wheel without the app, and both desktop builds run it on the wheel they install into the app."""
    job = next(job for job in named(name)["jobs"].values() if "steps" in job and any("check_wheel.py" in s.get("run", "") for s in steps_of(job)))
    steps = steps_of(job)
    stage = next(i for i, s in enumerate(steps) if s.get("name") == "Build the React app and stage it into the package")
    build = next(i for i, s in enumerate(steps) if s.get("name") == "Build the wheel")
    venv = next(i for i, s in enumerate(steps) if s.get("run") == "uv venv .venv --python 3.11")
    assert venv < stage < build, "after the virtual environment scripts/py needs, before the wheel is built"
    assert "(cd webui && npm ci --no-audit --no-fund && npm run build)" in steps[stage]["run"] and "scripts/py scripts/stage_webui.py" in steps[stage]["run"]
    assert steps[stage]["run"].index("npm run build") < steps[stage]["run"].index("stage_webui.py")
    assert "check_wheel.py" in steps[build]["run"]
    assert any(str(s["with"].get("cache-dependency-path", "")).find("sutra-pro/webui/package-lock.json") >= 0 for s in action_steps(job, "actions/setup-node@"))


def test_the_build_uploads_the_wheels_and_their_checksums_under_the_tag(rel):
    (upload,) = action_steps(rel["jobs"]["build"], "softprops/action-gh-release@")
    assert upload["uses"] == "softprops/action-gh-release@v2"
    with_ = upload["with"]
    assert with_["tag_name"] == "${{ inputs.tag || github.ref_name }}"
    assert with_["fail_on_unmatched_files"] is True
    assert with_["files"].split() == ["sutra-pro/release/*.whl", "sutra-pro/release/*.whl.sha256"]
    assert with_["make_latest"] == "false", "D100: the old product's site and updater read /releases/latest"
    assert with_["name"] == "${{ needs.guard.outputs.release_name }}"


def test_a_beta_tag_is_a_prerelease_and_a_stable_tag_is_not(rel):
    (upload,) = action_steps(rel["jobs"]["build"], "softprops/action-gh-release@")
    assert upload["with"]["prerelease"] == "${{ contains(inputs.tag || github.ref_name, '-beta.') }}"


def test_the_release_body_tells_how_to_install_and_names_the_assets(rel):
    (upload,) = action_steps(rel["jobs"]["build"], "softprops/action-gh-release@")
    body = upload["with"]["body"]
    assert "uv tool install https://github.com/${{ github.repository }}/releases/download/" in body
    assert "${{ steps.assets.outputs.wheel }}" in body and "sutra_pro-py3-none-any.whl" in body and "shasum -a 256 -c" in body


def test_verify_runs_on_ubuntu_macos_and_windows_without_fail_fast(rel):
    job = rel["jobs"]["verify"]
    assert job["runs-on"] == "${{ matrix.os }}"
    assert job["strategy"]["matrix"] == {"os": ["ubuntu-latest", "macos-15", "windows-latest"]}
    assert job["strategy"]["fail-fast"] is False


def test_verify_installs_the_published_wheel_not_the_one_the_build_made(rel):
    job = rel["jobs"]["verify"]
    assert [s["uses"] for s in steps_of(job) if "uses" in s] == ["astral-sh/setup-uv@v5"], "no checkout: only released files are used"
    download, checksums, install = commands(job)
    assert 'gh release download "$TAG" --repo "$GITHUB_REPOSITORY" --dir released' in download
    assert "--pattern '*.whl'" in download and "--pattern '*.whl.sha256'" in download
    assert 'check "${checksums[@]}"' in checksums and "shasum -a 256 -c" in checksums and "sha256sum -c" in checksums, "shasum, or sha256sum on Windows"
    assert 'cmp "${versioned[0]}" sutra_pro-py3-none-any.whl' in checksums
    assert 'uv venv "$RUNNER_TEMP/fresh" --python 3.11' in install
    for script in (checksums, install):
        assert script.index("shopt -s nullglob") < script.index("=("), "an unmatched glob must count as zero, not as one"
    assert '[ "${#checksums[@]}" -eq 2 ]' in checksums and '[ "${#versioned[@]}" -eq 1 ]' in checksums
    assert '[ "${#wheels[@]}" -eq 1 ]' in install
    assert 'if [ "$RUNNER_OS" = Windows ]; then bindir=Scripts; ext=.exe; fi' in install, "a Windows environment keeps its programs in Scripts, as .exe"
    assert 'uv pip install --python "$RUNNER_TEMP/fresh/$bindir/python$ext" "${wheels[0]}"' in install, "uv wants the interpreter's real file name"
    assert install.index('cd "$RUNNER_TEMP"') < install.index('"$RUNNER_TEMP/fresh/$bindir/sutra-pro$ext" --help')


def test_verify_downloads_with_the_workflow_token_through_env(rel):
    step = next(s for s in steps_of(rel["jobs"]["verify"]) if "gh release download" in s.get("run", ""))
    assert step["env"] == {"GH_TOKEN": "${{ github.token }}", "TAG": "${{ inputs.tag || github.ref_name }}"}


def test_release_wheel_names_the_two_assets_it_promises(rel):
    text = (WORKFLOWS / "sutra-pro-release-wheel.yml").read_text()
    assert "sutra_pro-py3-none-any.whl" in text and "-py3-none-any.whl" in text


# mutation: add a secrets.SUTRA_EVIDENCE_KEY env entry to the ci job -> this test goes red
def test_ci_and_release_wheel_use_no_secret():
    # ci.yml seals no evidence and release-wheel.yml attaches with the workflow token only. (release-macos signs with the Apple secrets,
    # release-windows uses none; each is pinned by its own test.)
    assert [text for text in strings(named("ci.yml")) if "secrets." in text] == []
    assert [text for text in strings(named("release-wheel.yml")) if "secrets." in text] == []


# mutation: add `SUTRA_EVIDENCE_KEY: x` to any step env of a sutra-pro workflow -> this test goes red for that file
@pytest.mark.parametrize("path", workflow_paths(), ids=lambda p: p.name)
def test_no_workflow_still_speaks_of_the_removed_release_evidence(path):
    """The signed evidence and the gate that read it were removed (D567): nothing may name them again."""
    text = "\n".join(strings(load(path)))
    for gone in ("SUTRA_EVIDENCE", "release_evidence", "release_gate", "evidence.json"):
        assert gone not in text, f"{path.name} names {gone}, which was removed with the dormant release gate"


# ---------------------------------------------------------------- docs/RELEASE.md

# mutation: rename the "sutra-pro-ci / backend-smoke" paragraph in docs/RELEASE.md -> this test goes red
def test_the_release_doc_names_the_workflows_jobs_assets_and_commands_that_exist():
    doc = (ROOT / "docs" / "RELEASE.md").read_text()
    for workflow, wf in (("sutra-pro-ci", named("ci.yml")), ("sutra-pro-vendor-check", named("vendor-check.yml")), ("sutra-pro-release-wheel", named("release-wheel.yml")),
                         ("sutra-pro-release-macos", named("release-macos.yml")), ("sutra-pro-release-windows", named("release-windows.yml"))):
        assert wf["name"] == workflow
        for job_id in wf["jobs"]:
            assert f"**{workflow} / {job_id}" in doc, f"docs/RELEASE.md does not describe {workflow} / {job_id}"
    for needle in ("sutra_pro-py3-none-any.whl", "sutra_pro-X.Y.Z-py3-none-any.whl", "sutra-pro-vX.Y.Z-beta.N", "uv tool install",
                   "gh workflow run sutra-pro-release-wheel -f tag=sutra-pro-vX.Y.Z --ref sutra-pro-vX.Y.Z", "shasum -a 256 -c", "REL-2", "check_wheel.py",
                   "check_release_tag.py", "scripts/backend_smoke.sh", "scripts/stage_webui.py", "prove_wheel_serves_react.py", "layout-report-<state>-<theme>",
                   "npm run test:e2e", "There is no separate release gate (D567)"):
        assert needle in doc, f"docs/RELEASE.md does not mention {needle!r}"
    assert "sutra_pro-py3-none-any.whl" in (WORKFLOWS / "sutra-pro-release-wheel.yml").read_text()


def test_the_repair_command_in_the_doc_is_the_one_the_guard_prints():
    doc = (ROOT / "docs" / "RELEASE.md").read_text()
    repair = "gh workflow run sutra-pro-release-wheel -f tag=sutra-pro-vX.Y.Z --ref sutra-pro-vX.Y.Z"
    assert repair in doc
    assert repair in (WORKFLOWS / "sutra-pro-release-wheel.yml").read_text()


# ---------------------------------------------------------------- the old product shares the repository (D100)

RELEASE_WORKFLOWS = ("release-wheel.yml", "release-macos.yml", "release-windows.yml")
OLD_PRODUCT_TAGS = ("v2.307.1-desktop", "v2.307.1-beta.1-desktop", "v2.0.0", "v0.1.0")
OUR_TAGS = ("sutra-pro-v0.1.0", "sutra-pro-v1.2.3-beta.4")


def uploads(wf):
    for job_id, job in wf["jobs"].items():
        for index, step in enumerate(steps_of(job)):
            if str(step.get("uses", "")).startswith("softprops/action-gh-release@"):
                yield f"jobs.{job_id}.steps[{index}]", step


@pytest.mark.parametrize("name", RELEASE_WORKFLOWS)
def test_every_release_upload_is_never_marked_latest_and_carries_the_release_name(name):
    """The old product's website and updater read /releases/latest. The release action marks a release Latest unless told not to."""
    found = list(uploads(named(name)))
    assert found, f"{name} uploads nothing"
    for where, step in found:
        assert step["with"].get("make_latest") == "false", f"{name} {where}: a Sutra Pro release must never become Latest"
        assert step["with"].get("name") == "${{ needs.guard.outputs.release_name }}", f"{name} {where}"
        assert step["with"].get("fail_on_unmatched_files") is True, f"{name} {where}"


@pytest.mark.parametrize("name", RELEASE_WORKFLOWS)
def test_a_release_workflow_starts_only_on_this_products_tags(name):
    patterns = triggers(named(name))["push"]["tags"]
    assert patterns == ["sutra-pro-v*"]
    for tag in OLD_PRODUCT_TAGS:
        assert not any(fnmatch.fnmatchcase(tag, pattern) for pattern in patterns), f"{name} would start on the old product's tag {tag}"
    for tag in OUR_TAGS:
        assert all(fnmatch.fnmatchcase(tag, pattern) for pattern in patterns)


@pytest.mark.parametrize("name", RELEASE_WORKFLOWS)
def test_a_release_workflow_has_a_guard_that_runs_first_on_ubuntu_and_everything_waits_for_it(name):
    wf = named(name)
    assert list(wf["jobs"])[0] == "guard" and wf["jobs"]["guard"]["runs-on"] == "ubuntu-latest" and not needs_of(wf["jobs"]["guard"])
    for job_id in wf["jobs"]:
        if job_id != "guard":
            assert "guard" in needs_closure(wf, job_id), f"{name}: {job_id} can run before the guard has passed"
    assert wf["jobs"]["guard"]["outputs"] == {"release_name": "${{ steps.tag.outputs.release_name }}"}


def test_the_old_products_release_workflows_do_not_start_on_this_products_tags():
    """Read from the repository's own folder when the old workflows are there (they are in the Sutra repository)."""
    checked = 0
    for old in ("release-dmg.yml", "release-windows.yml"):
        path = WORKFLOWS / old
        if not path.is_file():
            continue
        checked += 1
        patterns = triggers(load(path))["push"]["tags"]
        for tag in OUR_TAGS:
            assert not any(fnmatch.fnmatchcase(tag, pattern) for pattern in patterns), f"{old} would start on {tag}"
    if not checked:
        pytest.skip("the old product's workflows are not beside these (this is not the Sutra repository)")


def test_the_old_products_workflows_do_not_start_on_a_change_that_only_touches_this_folder():
    """Pushing sutra-pro/ to main must not run the old product's gates: each of its path-filtered workflows names its own folders."""
    checked = 0
    for old in ("plugin-release-gate.yml", "test-native.yml", "deploy-website.yml"):
        path = WORKFLOWS / old
        if not path.is_file():
            continue
        checked += 1
        for event in ("push", "pull_request"):
            filters = (triggers(load(path)).get(event) or {}).get("paths")
            if event == "pull_request" and filters is None and "pull_request" not in triggers(load(path)):
                continue
            assert filters, f"{old} {event} has no path filter: it would start on any change, this folder's included"
            assert not any(fnmatch.fnmatchcase("sutra-pro/sutra_app/main.py", pattern) for pattern in filters), old
    if not checked:
        pytest.skip("the old product's workflows are not beside these")


def starts_on(wf, event, files):
    """Would GitHub start this workflow for `event` on a change of exactly `files`? Its rule: a path filter starts the workflow when
    at least one changed file matches one of its patterns; no filter starts it on any change. `files` come with a branch, never a tag."""
    on = triggers(wf)
    if event not in on:
        return False
    rule = on[event] or {}
    if event == "push" and "tags" in rule and "branches" not in rule:
        return False                                              # a push of a tag only: a branch never starts it
    filters = rule.get("paths")
    return True if filters is None else any(fnmatch.fnmatchcase(f, pattern) for f in files for pattern in filters)


def test_a_pull_request_that_only_changes_the_shared_library_folder_starts_no_workflow_and_a_change_to_code_starts_the_whole_gate():
    """D881: the app opens pull requests that add templates under shared-library/ at the repository's root and touch nothing else. None of
    them may spend the 20 minutes of this product's gate (or any other workflow), and a change to the code must still run all of it."""
    shared = ["shared-library/templates/website/section/made-up/v1/item.json", "shared-library/templates/website/section/made-up/v1/spec.json",
              "shared-library/run-templates/made-up/v1/template.json", "shared-library/library.json"]
    every = sorted(WORKFLOWS.glob("*.yml"))
    assert "sutra-pro-ci.yml" in [p.name for p in every]
    for path in every:
        for event in ("pull_request", "push"):
            assert not starts_on(load(path), event, shared), f"{path.name} would start on a {event} that only adds shared templates"
    code = ["sutra-pro/sutra_app/engine/shared_share.py"]
    for name in ("ci.yml", "vendor-check.yml"):
        for event in ("pull_request", "push"):
            assert starts_on(named(name), event, code), f"{name} must start on a {event} that changes this product's code"
            assert starts_on(named(name), event, shared + code), f"{name} must start when a change to code comes with shared templates"
    wanted = {"backend-smoke", "engine", "webui", "layout", "e2e", "desktop", "package", "windows-sandbox"}
    assert set(named("ci.yml")["jobs"]) == wanted, "a change to code runs every job: none of them has a path condition of its own"
    assert not [name for name, job in named("ci.yml")["jobs"].items() if "if" in job]


# ---------------------------------------------------------------- sutra-pro-release-windows.yml

@pytest.fixture(scope="module")
def win():
    return named("release-windows.yml")


def test_release_windows_has_the_jobs_guard_exe_verify_and_only_exe_can_write(win):
    assert win["name"] == "sutra-pro-release-windows"
    assert list(win["jobs"]) == ["guard", "exe", "verify"]
    assert win["permissions"] == {"contents": "read"}
    assert win["jobs"]["exe"]["permissions"] == {"contents": "write"}
    assert "permissions" not in win["jobs"]["guard"] and "permissions" not in win["jobs"]["verify"]
    assert win["jobs"]["exe"]["runs-on"] == "windows-latest" and win["jobs"]["verify"]["runs-on"] == "windows-latest"
    assert needs_of(win["jobs"]["exe"]) == ["guard"] and sorted(needs_of(win["jobs"]["verify"])) == ["exe", "guard"]
    assert win["concurrency"] == {"group": "sutra-pro-release-windows-${{ inputs.tag || github.ref_name }}", "cancel-in-progress": False}
    assert triggers(win)["workflow_dispatch"]["inputs"]["tag"]["required"] is True


def test_release_windows_runs_bash_inside_the_product_folder_by_default(win):
    assert win["defaults"] == {"run": {"shell": "bash", "working-directory": "sutra-pro"}}


def test_the_exe_job_proves_the_folder_then_the_installer_before_it_uploads_anything(win):
    texts = [s.get("run", s.get("uses", "")) for s in steps_of(win["jobs"]["exe"])]
    order = ["uv build --wheel", "build_desktop_app.py", "prove_desktop_app.py --app \"build/Sutra Pro\"", "choco install innosetup",
             "sutra-pro-desktop.iss", "Sutra-Pro-Setup-x64.exe /VERYSILENT", "make_archive", "sha256sum", "softprops/action-gh-release"]
    positions = [next(i for i, text in enumerate(texts) if key in text) for key in order]
    assert positions == sorted(positions), dict(zip(order, positions))


def test_the_exe_job_names_what_it_publishes_and_checks_the_wheel_against_the_tag(win):
    (upload,) = action_steps(win["jobs"]["exe"], "softprops/action-gh-release@")
    assert upload["with"]["files"].split() == [
        "sutra-pro/release/Sutra-Pro-Setup-x64.exe", "sutra-pro/release/Sutra-Pro-Setup-x64.exe.sha256",
        "sutra-pro/release/Sutra-Pro-win-x64.zip", "sutra-pro/release/Sutra-Pro-win-x64.zip.sha256"]
    assert upload["with"]["prerelease"] == "${{ contains(inputs.tag || github.ref_name, '-beta.') }}"
    assert "body" not in upload["with"], "sutra-pro-release-wheel.yml owns the release text"
    build = next(s for s in steps_of(win["jobs"]["exe"]) if "build_desktop_app.py" in s.get("run", ""))
    assert 'want="${TAG#sutra-pro-v}"' in build["run"] and "sutra_pro-$want-py3-none-any.whl" in build["run"]
    assert "--target win-x64" in build["run"] and 'echo "VERSION=$want" >> "$GITHUB_ENV"' in build["run"]
    assert win["jobs"]["exe"]["env"] == {"TAG": "${{ inputs.tag || github.ref_name }}"}


def test_git_bash_does_not_rewrite_the_installers_slash_options(win):
    """/VERYSILENT and /DAppVersion=... look like POSIX paths to Git Bash, which would turn them into C:/Program Files/Git/... first."""
    for job_id in ("exe", "verify"):
        for step in steps_of(win["jobs"][job_id]):
            run = step.get("run", "")
            if "/VERYSILENT" in run or "/DAppVersion" in run:
                assert step.get("env", {}).get("MSYS2_ARG_CONV_EXCL") == "*", f"{job_id}: {step.get('name')}"


def test_the_installer_is_run_silently_into_a_scratch_folder_and_uninstalled_again(win):
    for job_id in ("exe", "verify"):
        step = next(s for s in steps_of(win["jobs"][job_id]) if "/VERYSILENT" in s.get("run", ""))
        run = step["run"]
        assert "/SUPPRESSMSGBOXES" in run and "/NORESTART" in run and '"/DIR=$target"' in run
        assert "prove_desktop_app.py" in run and 'unins000.exe" /VERYSILENT' in run
        assert run.index("prove_desktop_app.py") < run.index("unins000.exe"), "prove the installed copy, then remove it"
        assert '"$RUNNER_TEMP/installed/Sutra Pro.exe"' in run, "what the installer installs and the uninstaller removes is the Electron app"
        assert "the uninstaller left the app behind" in run


def test_verify_installs_what_was_published_and_not_what_the_build_job_had(win):
    job = win["jobs"]["verify"]
    assert job["env"]["EXE_RESULT"] == "${{ needs.exe.result }}" and job["if"] == "always() && needs.guard.result == 'success'"
    download = next(s for s in steps_of(job) if "gh release download" in s.get("run", ""))
    assert "--pattern 'Sutra-Pro-Setup-x64.exe*'" in download["run"] and "--pattern 'Sutra-Pro-win-x64.zip*'" in download["run"]
    assert "sha256sum -c" in download["run"] and "20000000" in download["run"]
    assert "released/Sutra-Pro-Setup-x64.exe /VERYSILENT" in next(s for s in steps_of(job) if "/VERYSILENT" in s.get("run", ""))["run"]
    assert any("Sutra-Pro-win-x64.zip" in s.get("run", "") and "prove_desktop_app.py" in s.get("run", "") for s in steps_of(job))


def test_the_exe_job_sets_up_node_22_caches_electron_and_keeps_the_proofs_picture(win):
    job = win["jobs"]["exe"]
    (node,) = action_steps(job, "actions/setup-node@")
    assert str(node["with"]["node-version"]) == "22"
    cache = next(s for s in steps_of(job) if s.get("name") == "Cache the Electron download")
    assert cache["uses"] == "actions/cache@v4" and "hashFiles('sutra-pro/desktop/package-lock.json')" in cache["with"]["key"]
    proof = next(s for s in steps_of(job) if "prove_desktop_app.py --app \"build/Sutra Pro\"" in s.get("run", ""))
    assert "--keep proof" in proof["run"]
    (keep,) = action_steps(job, "actions/upload-artifact@")
    assert keep["if"] == "always()" and keep["with"]["path"] == "sutra-pro/proof/" and keep["with"]["name"] == "proof-win-x64"


def test_verify_also_proves_an_upgrade_of_the_real_0_1_0_installer_and_skips_loudly_when_it_is_gone(win):
    step = next(s for s in steps_of(win["jobs"]["verify"]) if s.get("name") == "The published installer upgrades a 0.1.0 install in place")
    run = step["run"]
    assert step["env"]["MSYS2_ARG_CONV_EXCL"] == "*", "Git Bash must not rewrite /VERYSILENT and /DIR= as paths"
    assert "gh release download sutra-pro-v0.1.0" in run and "::notice::the 0.1.0 installer is not on its release any more" in run
    order = [run.index(marker) for marker in ("old/Sutra-Pro-Setup-x64.exe /VERYSILENT", "released/Sutra-Pro-Setup-x64.exe /VERYSILENT", "prove_desktop_app.py", "unins000.exe")]
    assert order == sorted(order), "the old one first, the published one over it, then the proof, then the uninstall"
    for leftover in ('python "Sutra Pro.cmd" "Quit Sutra Pro.cmd" icon',):
        assert leftover in run, "the 0.1.x layout must be gone after the upgrade"
    names = [s.get("name") for s in steps_of(win["jobs"]["verify"])]
    assert names.index(step["name"]) < names.index("The published zip unpacks to the same app")


def test_release_windows_uses_no_secret_but_the_workflow_token():
    assert [text for text in strings(named("release-windows.yml")) if "secrets." in text] == []


def test_the_installer_is_built_with_the_flags_the_script_requires(win):
    step = next(s for s in steps_of(win["jobs"]["exe"]) if "sutra-pro-desktop.iss" in s.get("run", ""))
    for define in ("/DAppVersion=$VERSION", "/DSourceDir=", "/DOutputDir=", "/DIconFile="):
        assert define in step["run"], define
