"""The settings of a builder call that has a shell (D612), spelled out, and the check that refuses a call whose shell would not be confined.

Nothing here starts a model. The exact dict is compared whole, so a key that is added, dropped or changed is a red test; `confinement_problems` is shown to reject each single weakening of it; and the Claude
connector is shown to start NO process when it is handed settings that do not confine.
"""
from __future__ import annotations

import copy
import json
import os
import tempfile

import pytest

from sutra_app.connectors import claude as claude_module
from sutra_app.connectors import shell_settings
from sutra_app.connectors.claude import ClaudeConnector, run_tools_settings, worker_sandbox_settings
from sutra_app.connectors.errors import InvalidRequestError
from sutra_app.connectors.models import ConnectorConfig
from sutra_app.connectors.node_tools import NodeRights
from sutra_app.connectors.shell_gate import ShellFacts
from sutra_app.connectors.shell_settings import CLI_KEYS, SCRATCH_DENY_WRITE, SECRET_DIRS, SECRET_FILES, builder_shell_settings, confinement_problems, srt_view
from sutra_app.connectors.workroot import default_work_root
from sutra_app.engine.port import CallTag, CompletionRequest, ToolGrant

NODE_TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")


@pytest.fixture
def places(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    data = tmp_path / "data"
    data.mkdir()
    return {"cwd": os.path.realpath(root / "out"), "root": os.path.realpath(root), "data": str(data), "env": str(tmp_path / "data" / ".env"),
            "outside": str(tmp_path / "claude-config-outside-home")}


@pytest.fixture
def grant(places):
    return ToolGrant(tools=("Read", "Write", "Edit", "Glob", "Grep", "Bash"), allow=("Read", "Glob", "Grep", "Bash", f"Edit(/{places['cwd']}/**)", "Edit(./**)"),
                     cwd=places["cwd"], root=places["root"], usd=0.5, log_chars=10, sandbox=True, sandbox_ready=True, confined_shell=True,
                     private_paths=(places["outside"], "/placeholder/.claude"))


def scratch_for(places, work_root=None):
    """The places outside the home folder that hold other projects' prompts and the user's scratchpads, spelled out here rather than taken from the code under test."""
    tmp = os.path.realpath(tempfile.gettempdir())
    root = os.path.realpath(work_root or default_work_root(places["data"]))
    found = [root, os.path.join(tmp, f"sutra-app-{os.getuid()}"), tmp, *([os.path.realpath(os.environ["TMPDIR"])] if os.environ.get("TMPDIR") else []),
             "/tmp/claude", "/private/tmp/claude", "/tmp/claude*", "/private/tmp/claude*"]
    return list(dict.fromkeys(found))


def expected(places, grant):
    return {
        "sandbox": {
            "enabled": True, "failIfUnavailable": True, "autoAllowBashIfSandboxed": True, "allowUnsandboxedCommands": False, "excludedCommands": [],
            "filesystem": {"denyRead": ["~/", places["root"], os.path.realpath(places["outside"]), os.path.realpath("/placeholder/.claude"), os.path.realpath(places["data"]),
                                         os.path.realpath(places["env"]), *SECRET_DIRS, *SECRET_FILES, *scratch_for(places)],
                           "allowRead": [places["cwd"]], "allowWrite": [places["cwd"]], "denyWrite": ["/tmp/claude", "/private/tmp/claude"]},
            "network": {"strictAllowlist": True, "allowedDomains": []},
        },
        "permissions": {"allow": list(grant.allow), "additionalDirectories": [], "blockReadsOutsideWorkingDirectories": True, "deny": ["WebFetch", "WebSearch"]},
    }


def test_the_settings_are_exactly_these(places, grant):
    got = builder_shell_settings(grant, data_dir=places["data"], env_file=places["env"])
    assert got == expected(places, grant)
    assert confinement_problems(got, grant) == []
    json.dumps(got)                                                         # it goes on the command line


def test_the_secret_lists_are_d587s_own_and_no_home_path_is_written_in_them():
    assert SECRET_DIRS == ("~/.ssh", "~/.aws", "~/.gnupg", "~/.config/gcloud", "~/.config/gh", "~/.kube", "~/.docker", "~/.azure")
    assert SECRET_FILES == ("~/.netrc", "~/.npmrc", "~/.pypirc", "~/.git-credentials")
    assert claude_module._SECRET_DIRS is SECRET_DIRS and claude_module._SECRET_FILES is SECRET_FILES


def test_extra_folders_are_allowed_back_for_reading_and_writing_and_a_duplicate_is_listed_once(places, grant, tmp_path):
    extra = tmp_path / "extra"
    extra.mkdir()
    wide = grant.model_copy(update={"extra": (str(extra),), "private_paths": (places["data"], places["data"])})
    got = builder_shell_settings(wide, data_dir=places["data"], env_file=places["env"])
    fs = got["sandbox"]["filesystem"]
    assert fs["allowRead"] == fs["allowWrite"] == [places["cwd"], os.path.realpath(extra)] and got["permissions"]["additionalDirectories"] == [os.path.realpath(extra)]
    assert fs["denyRead"].count(os.path.realpath(places["data"])) == 1 and confinement_problems(got, wide) == []


def mutate(settings, path, value):
    out = copy.deepcopy(settings)
    node = out
    for key in path[:-1]:
        node = node[key]
    if value is DELETE:
        del node[path[-1]]
    else:
        node[path[-1]] = value
    return out


DELETE = object()
WEAKENINGS = [
    (("sandbox", "enabled"), False, "sandbox.enabled"),
    (("sandbox", "failIfUnavailable"), False, "failIfUnavailable"),
    (("sandbox", "failIfUnavailable"), DELETE, "failIfUnavailable"),
    (("sandbox", "autoAllowBashIfSandboxed"), False, "autoAllowBashIfSandboxed"),
    (("sandbox", "allowUnsandboxedCommands"), True, "allowUnsandboxedCommands"),
    (("sandbox", "allowUnsandboxedCommands"), DELETE, "allowUnsandboxedCommands"),
    (("sandbox", "excludedCommands"), ["git"], "excludedCommands"),
    (("sandbox", "excludedCommands"), DELETE, "excludedCommands"),
    (("sandbox", "filesystem", "denyRead"), [], "home folder"),
    (("sandbox", "filesystem", "allowRead"), ["/"], "reading are not the builder's own"),
    (("sandbox", "filesystem", "allowWrite"), ["/"], "writing are not the builder's own"),
    (("sandbox", "filesystem", "allowWrite"), DELETE, "writing are not the builder's own"),
    (("sandbox", "network"), DELETE, "network is not closed"),
    (("sandbox", "network", "allowedDomains"), ["example.com"], "network is not closed"),
    (("sandbox", "network", "strictAllowlist"), False, "network is not closed"),
    (("permissions", "deny"), ["WebFetch"], "WebSearch is not denied"),
    (("permissions", "deny"), DELETE, "WebFetch is not denied"),
    (("permissions", "allow"), ["Read", "Bash", "WebFetch(domain:*)"], "a web tool is allowed"),
    (("permissions", "allow"), ["Read", "Bash", "WebSearch"], "a web tool is allowed"),
    (("permissions", "blockReadsOutsideWorkingDirectories"), False, "reads outside"),
    (("permissions", "blockReadsOutsideWorkingDirectories"), DELETE, "reads outside"),
]


@pytest.mark.parametrize("path, value, word", WEAKENINGS, ids=[f"{'.'.join(p)}={'deleted' if v is DELETE else v}" for p, v, _ in WEAKENINGS])
def test_each_single_weakening_is_named(places, grant, path, value, word):
    weak = mutate(expected(places, grant), path, value)
    problems = confinement_problems(weak, grant)
    assert problems and any(word in line for line in problems), problems


@pytest.mark.parametrize("what", ["~/", "root", *SECRET_DIRS, *SECRET_FILES])
def test_dropping_any_single_denied_read_is_named(places, grant, what):
    weak = expected(places, grant)
    target = places["root"] if what == "root" else what
    weak["sandbox"]["filesystem"]["denyRead"].remove(target)
    assert confinement_problems(weak, grant)


def test_the_apps_temp_work_root_and_the_scratch_places_are_denied_for_reading(places, grant):
    """D612 review (security 2): the work root holds every chat's grounding (`system.txt`), session and the `system.md` of calls being made; `/tmp/claude*` holds the user's own Claude sessions. A builder in
    one project must read none of them, as the Read tool could not."""
    got = builder_shell_settings(grant, data_dir=places["data"], env_file=places["env"])
    fs = got["sandbox"]["filesystem"]
    root = os.path.realpath(default_work_root(places["data"]))
    for place in (root, os.path.dirname(root), os.path.realpath(tempfile.gettempdir()), "/tmp/claude*", "/private/tmp/claude*", "/tmp/claude", "/private/tmp/claude"):
        assert place in fs["denyRead"], place
    assert fs["denyWrite"] == list(SCRATCH_DENY_WRITE) == ["/tmp/claude", "/private/tmp/claude"]
    assert os.path.realpath(grant.cwd) in fs["allowRead"]                       # the builder's own folder stays readable, whatever is denied above it


def test_a_work_root_that_is_not_the_default_one_is_denied_too_and_is_required_by_the_check(places, grant, tmp_path):
    other = str(tmp_path / "elsewhere" / "work-x")
    got = builder_shell_settings(grant, data_dir=places["data"], env_file=places["env"], work_root=other)
    assert os.path.realpath(other) in got["sandbox"]["filesystem"]["denyRead"] and confinement_problems(got, grant, work_root=other) == []
    default_only = builder_shell_settings(grant, data_dir=places["data"], env_file=places["env"])
    assert any("work-x" in line for line in confinement_problems(default_only, grant, work_root=other))
    assert run_tools_settings(grant, data_dir=places["data"], env_file=places["env"], work_root=other) == got


def test_dropping_any_scratch_place_from_the_denied_reads_is_refused(places, grant):
    """The canary row of the review: for every place that holds the app's or the user's scratch, a settings without it is not run."""
    root = os.path.realpath(default_work_root(places["data"]))
    for place in scratch_for(places):
        weak = expected(places, grant)
        weak["sandbox"]["filesystem"]["denyRead"].remove(place)
        problems = confinement_problems(weak, grant, work_root=root)
        assert any(place in line and "not denied for reading" in line for line in problems), (place, problems)


@pytest.mark.parametrize("place", SCRATCH_DENY_WRITE)
def test_dropping_a_denied_write_of_the_shared_scratch_is_refused(places, grant, place):
    weak = expected(places, grant)
    weak["sandbox"]["filesystem"]["denyWrite"].remove(place)
    assert any(place in line and "denied for writing" in line for line in confinement_problems(weak, grant))


@pytest.mark.parametrize("update, word", [({"sandbox": False}, "on and ready"), ({"sandbox_ready": False}, "on and ready"),
                                          ({"tools": ("Read", "Bash", "WebFetch")}, "a web tool is offered"), ({"tools": ("Read", "Bash", "WebSearch")}, "a web tool is offered")])
def test_a_grant_that_is_not_ready_or_offers_a_web_tool_fails_the_check(places, grant, update, word):
    odd = grant.model_copy(update=update)
    assert any(word in line for line in confinement_problems(expected(places, odd), odd))


def test_garbage_settings_are_a_problem_and_never_a_crash(grant):
    for junk in ({}, {"sandbox": 1, "permissions": 2}, {"sandbox": {}, "permissions": {}}, [], None):
        assert confinement_problems(junk, grant)


def test_the_srt_view_is_the_settings_own_filesystem_and_no_network(places, grant):
    settings = builder_shell_settings(grant, data_dir=places["data"], env_file=places["env"])
    view = srt_view(settings)
    assert view["filesystem"] == settings["sandbox"]["filesystem"] and view["filesystem"]["allowRead"] == view["filesystem"]["allowWrite"] == [places["cwd"]]
    assert "~/" in view["filesystem"]["denyRead"] and places["root"] in view["filesystem"]["denyRead"] and view["network"] == {"allowedDomains": [], "deniedDomains": []}


# ---- the connector ------------------------------------------------------------------------------------------------------------------

def test_run_tools_settings_for_a_confined_grant_is_the_shell_settings_and_for_any_other_grant_it_is_what_it_was(places, grant):
    assert run_tools_settings(grant, data_dir=places["data"], env_file=places["env"]) == expected(places, grant)
    ordinary = grant.model_copy(update={"confined_shell": False, "tools": ("Read", "Bash", "WebSearch", "WebFetch"), "allow": ("Read", "Bash", "WebFetch(domain:*)")})
    assert run_tools_settings(ordinary, data_dir=places["data"], env_file=places["env"]) == {
        "sandbox": {"enabled": True, "autoAllowBashIfSandboxed": True, "allowUnsandboxedCommands": False,
                    "filesystem": {"denyRead": ["~/"], "allowRead": [places["cwd"]], "allowWrite": [places["cwd"]]}},
        "permissions": {"allow": ["Read", "Bash", "WebFetch(domain:*)"], "additionalDirectories": [], "blockReadsOutsideWorkingDirectories": True}}
    assert run_tools_settings(ordinary) == run_tools_settings(ordinary, data_dir=places["data"], env_file=places["env"])           # the old one-argument call still works
    unsandboxed = ordinary.model_copy(update={"sandbox": False})
    assert run_tools_settings(unsandboxed) == {"permissions": {"allow": ["Read", "Bash", "WebFetch(domain:*)"], "additionalDirectories": [], "blockReadsOutsideWorkingDirectories": True}}


def test_a_confined_grant_without_the_data_places_is_refused(grant):
    with pytest.raises(InvalidRequestError, match="data folder"):
        run_tools_settings(grant)


def test_the_connector_refuses_and_starts_no_process_when_the_settings_do_not_confine(fake, tmp_path, places, grant, monkeypatch):
    """Even with a router that offered the shell, a weakened settings (here: the network left open) never reaches a program."""
    real = shell_settings.builder_shell_settings

    def weak(g, **kw):
        out = real(g, **kw)
        out["sandbox"]["network"] = {"allowedDomains": ["example.com"]}
        return out
    monkeypatch.setattr(claude_module, "builder_shell_settings", weak)
    fake.sequence("ok_plain").reply(text="built")
    cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
    from sutra_app.connectors.router import Router
    from tests.connectors.test_node_builder_tools import policy
    router = Router({"claude": ClaudeConnector(cfg)}, policy(), sleep=lambda s: None)
    router.node_rights = NodeRights((0, 1, 2, 3, 4), "git_reads")
    router.shell_facts = lambda: ShellFacts(platform="darwin", killed=False, j2_sandbox=None, backend=True, program=True, managed_policy=False)
    monkeypatch.setattr(claude_module, "program_knows", lambda exe, keys: True)
    try:
        with pytest.raises(InvalidRequestError, match="would not be confined"):
            router.complete(CompletionRequest(system="s", user="u", tag=NODE_TAG, run_tools=grant))
    finally:
        router.close()
    assert fake.model_calls("claude") == []


def test_the_connector_looks_at_the_program_itself_and_starts_nothing_when_it_does_not_know_the_keys(fake, tmp_path, grant):
    """A second look, in the connector that starts the program, independent of the router's verdict: the fake program holds none of the settings keys, so a confined grant is refused before a spawn."""
    cfg = ConnectorConfig(**fake.config_kwargs(tmp_path))
    from sutra_app.connectors.router import Router
    from tests.connectors.test_node_builder_tools import policy
    router = Router({"claude": ClaudeConnector(cfg)}, policy(), sleep=lambda s: None)
    router.node_rights = NodeRights((0, 1, 2, 3, 4), "git_reads")
    router.shell_facts = lambda: ShellFacts(platform="darwin", killed=False, j2_sandbox=None, backend=True, program=True, managed_policy=False)      # the router was told yes
    try:
        with pytest.raises(InvalidRequestError, match="knows the sandbox settings"):
            router.complete(CompletionRequest(system="s", user="u", tag=NODE_TAG, run_tools=grant))
    finally:
        router.close()
    assert fake.model_calls("claude") == []


def test_the_d587_worker_settings_are_byte_for_byte_what_they_were(places):
    out = worker_sandbox_settings(places["cwd"], places["data"], places["env"])
    assert list(out["sandbox"]) == ["enabled", "failIfUnavailable", "allowUnsandboxedCommands", "excludedCommands", "autoAllowBashIfSandboxed", "filesystem", "network"]
    assert out["sandbox"]["filesystem"]["denyRead"][2:] == [*SECRET_DIRS, *SECRET_FILES]
    assert out["permissions"]["deny"][:2] == ["WebFetch", "WebSearch"] and "allow" not in out["permissions"]


def test_the_cli_keys_the_gate_looks_for_are_exactly_the_keys_the_settings_rely_on(places, grant):
    """D612 (program check): the gate offers a shell only to a program whose bytes hold every key listed in CLI_KEYS. A key the settings send and the list lacks would be taken on trust."""
    got = builder_shell_settings(grant, data_dir=places["data"], env_file=places["env"])
    structure = {"sandbox", "permissions", "enabled", "filesystem", "network", "allow", "deny", "additionalDirectories"}

    def keys(node):
        for k, v in node.items():
            yield k
            if isinstance(v, dict):
                yield from keys(v)
    sent = {k for k in keys(got) if k not in structure}
    assert sent == set(CLI_KEYS), (sent ^ set(CLI_KEYS))
