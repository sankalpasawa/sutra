"""The `--settings` of a builder call that has a shell, and the check that they really confine it (D612).

A project step's builder is offered `Bash` only with these settings (`connectors/node_tools.narrow` marks the grant `confined_shell`; `connectors/claude.run_tools_settings` calls `builder_shell_settings`
for such a grant and then `confinement_problems` on its own result; any problem stops the call before a program is started). What they do, in the program's own words for its sandbox:

    the sandbox is required       `failIfUnavailable`: without it a missing backend (Linux without bubblewrap) runs the shell unconfined
    nothing runs outside it       `autoAllowBashIfSandboxed` (no prompt: the grant call has no way to answer one), `allowUnsandboxedCommands` false, `excludedCommands` empty
    reads                         `~/` denied, the run folder (other builders' folders, the host's files), the sign-in and data folders and `.env`, and the secret lists of D587 denied; the app's
                                  temp work root (every chat's grounding and session, the system prompt of every call being made), the folder that holds it, the real temp folder, the shared temp folders (`/tmp`, `/var/tmp`) and the
                                  program's own shared scratch (`/tmp/claude*`, which also holds the user's own Claude sessions) and, on macOS, the whole per-user folder of the OS (`per_user_folders`: the other apps' caches and data) denied; only the builder's own folder allowed back
    writes                        only the builder's own folder (the program's shared scratch, which it always leaves writable, is denied too)
    the program's temp files      a folder of this one call (`new_call_tmp`, given to the program as `CLAUDE_CODE_TMPDIR`), allowed back for reading and writing and removed after the call. Without it every
                                  command of the real program failed: its working-folder note and its output files sit in the shared scratch, which is denied (review round 9). The shared scratch stays denied
    network                       none: `strictAllowlist` with no domain, so a `WebFetch(domain:*)` could not open it either; `WebFetch` and `WebSearch` are neither offered nor allowed, and denied
"""
from __future__ import annotations

import os
import tempfile
from collections.abc import Iterable
from typing import Any

__all__ = ["CALL_TMP_PREFIX", "CLI_KEYS", "SCRATCH_DENY_WRITE", "SECRET_DIRS", "SECRET_FILES", "builder_shell_settings", "call_tmp_place", "confinement_problems", "new_call_tmp", "per_user_folders",
           "scratch_places", "shared_temp_folders", "srt_view"]

# The settings keys the shell's confinement relies on. A `claude` program that does not know one drops it without a word (it says "This field was ignored" only in its own log), so the gate (`shell_gate`,
# condition 8) offers a shell only to a program whose own bytes contain every name here, and a test holds this list to the keys `builder_shell_settings` really sends.
CLI_KEYS = ("failIfUnavailable", "strictAllowlist", "allowedDomains", "excludedCommands", "allowUnsandboxedCommands", "autoAllowBashIfSandboxed", "denyRead", "allowRead", "allowWrite", "denyWrite",
            "blockReadsOutsideWorkingDirectories")

# Known credential/secret locations (D587), kept as `~` literals so no home path is written into a file. `claude.py` imports them under their old names.
SECRET_DIRS = ("~/.ssh", "~/.aws", "~/.gnupg", "~/.config/gcloud", "~/.config/gh", "~/.kube", "~/.docker", "~/.azure")
SECRET_FILES = ("~/.netrc", "~/.npmrc", "~/.pypirc", "~/.git-credentials")


# The program's own shared scratch folders, which its sandbox leaves writable and readable whatever the settings say (measured in the 2.1.308 binary), and the place the user's own Claude sessions keep theirs.
SCRATCH_DENY_WRITE = ("/tmp/claude", "/private/tmp/claude")
_SCRATCH_GLOBS = ("/tmp/claude*", "/private/tmp/claude*")


def scratch_places(work_root: Any = None, data_dir: Any = None) -> list[str]:
    """Every place outside `~/` where the app or the user keeps something a builder in one project must not read (project isolation): the app's temp work root (`work_root`, else the default one of `data_dir`),
    the folder that holds it (`<tmp>/sutra-app-<uid>`), the real temp folder (also what `$TMPDIR` names) and the program's shared scratch (`/tmp/claude*`, `/private/tmp/claude*`). A glob matches nothing where the
    runtime does not read globs; the exact names are listed as well."""
    from sutra_app import oslayer
    tmp = os.path.realpath(tempfile.gettempdir())
    places: list[str] = []
    if work_root is not None:
        places.append(_real(work_root))
    elif data_dir is not None:
        from .workroot import default_work_root
        places.append(_real(default_work_root(data_dir)))
    places += [os.path.join(tmp, f"sutra-app-{oslayer.user_token()}"), tmp, *per_user_folders()]
    if os.environ.get("TMPDIR"):
        places.append(_real(os.environ["TMPDIR"]))
    places += [*shared_temp_folders(), *SCRATCH_DENY_WRITE, *_SCRATCH_GLOBS]
    return _unique(places)


# The temp folders every process of every user shares on a POSIX system (the list `tempfile` itself falls back to). The app's own `$TMPDIR` is not one of them on macOS (it is a per-user folder), so denying
# only the temp folder `tempfile` names left these readable in the real sandbox: whatever other programs and users leave there is not a builder's to read.
_SHARED_TEMP = ("/tmp", "/var/tmp", "/usr/tmp")


def shared_temp_folders() -> list[str]:
    """The shared temp folders that exist here, as spelled and as the OS resolves them (`/tmp` is a link to `/private/tmp` on macOS and the runtime reads either). Empty where there are none (Windows)."""
    found: list[str] = []
    for name in _SHARED_TEMP:
        if os.path.isdir(name):
            found += [name, os.path.realpath(name)]
    return _unique(found)


_DARWIN_USER_DIRS = (65536, 65537, 65538)      # `confstr` names of macOS's own per-user folders: `_CS_DARWIN_USER_DIR`, `_CS_DARWIN_USER_TEMP_DIR`, `_CS_DARWIN_USER_CACHE_DIR` (unistd.h; Python has no name for them)


def per_user_folders(confstr=None) -> list[str]:
    """The folders the OS itself keeps one user's temp, cache and data areas in, as the OS says them (macOS: the three `confstr` answers all sit in one `/private/var/folders/xx/yyyy`, which also holds every
    app's per-user cache and data: another app's files, not the builder's). The parent of those, not just the temp folder, is what a shell must not read. Where the OS has no such answer (Linux, Windows) the list
    is empty. An answer that is the root or a top-level folder is not used (a parent that wide would deny the whole disk)."""
    found: list[str] = []
    confstr = confstr or getattr(os, "confstr", None)          # looked up now, not when the module loads: Windows has no `os.confstr` and importing this must not fail there
    if confstr is None:
        return found
    for name in _DARWIN_USER_DIRS:
        try:
            raw = confstr(name)
        except (ValueError, OSError, AttributeError):
            continue
        if not raw or not os.path.isabs(raw) or not raw.strip(os.sep):          # an answer that is empty, relative or the root would be read against the host's own folder
            continue
        parent = os.path.dirname(_real(raw.rstrip(os.sep)))
        if parent.count(os.sep) >= 4:
            found.append(parent)
    return _unique(found)


# The name a call's own temp folder starts with. It must not start like the program's shared scratch (`/tmp/claude*`), and it is short on purpose, as is the folder it is made in: the program moves its commands'
# temp files back to the shared scratch when `<CLAUDE_CODE_TMPDIR>/claude-<uid>` is too long for a unix socket (2.1.308: over 44 bytes), which the app's own work root (about 110 bytes on macOS) always was.
CALL_TMP_PREFIX = "sp-"


def new_call_tmp() -> str:
    """A fresh private folder (mode 0700, a random name) for the temp files of one confined call, in the first shared temp folder of the system. The caller removes it after the call. "" where there is none."""
    shared = shared_temp_folders()
    return os.path.realpath(tempfile.mkdtemp(prefix=CALL_TMP_PREFIX, dir=os.path.realpath(shared[0]))) if shared else ""


def call_tmp_place() -> str:
    """The shape of a call's temp folder without making one: what the settings name when the program is only asked whether it takes them. "" where there is none."""
    shared = shared_temp_folders()
    return os.path.join(os.path.realpath(shared[0]), CALL_TMP_PREFIX + "asked") if shared else ""


def _call_tmp_problems(call_tmp: str, denied: Iterable[str], folders: Iterable[str]) -> list[str]:
    """Why `call_tmp` may not be allowed back: it must be a folder of its own directly under a shared temp folder, named as `new_call_tmp` names it, and nothing that is denied (or the builder's) may lie in it,
    so that allowing it back opens nothing else."""
    real = os.path.realpath(call_tmp)
    parents = [os.path.realpath(x) for x in shared_temp_folders()]
    inside = real + os.sep
    if real != call_tmp or os.path.dirname(real) not in parents or not os.path.basename(real).startswith(CALL_TMP_PREFIX) \
            or any(str(p) == real or str(p).startswith(inside) for p in (*denied, *folders)):
        return ["the call's temp folder is not a folder of its own in a shared temp folder"]
    return []


def _real(path: str) -> str:
    return os.path.realpath(os.path.expanduser(str(path)))


def _unique(items: Iterable[str]) -> list[str]:
    return list(dict.fromkeys(items))


def builder_shell_settings(grant: Any, *, data_dir: Any, env_file: Any, work_root: Any = None, call_tmp: str = "") -> dict:
    """The settings of a builder call that has a shell, for the grant (its `cwd`, `root`, `extra`, `allow`, `private_paths`). `data_dir` and `env_file` are the app's own data folder and secrets file;
    `work_root` is the connector's temp work root (default: the one of `data_dir`), `call_tmp` the program's temp folder for this call (`new_call_tmp`)."""
    folders = [os.path.realpath(grant.cwd)] + [os.path.realpath(x) for x in grant.extra]
    allowed = folders + ([call_tmp] if call_tmp else [])
    deny_read = _unique(["~/", os.path.realpath(grant.root), *(_real(p) for p in grant.private_paths), _real(data_dir), _real(env_file), *SECRET_DIRS, *SECRET_FILES,
                               *scratch_places(work_root, data_dir)])
    return {
        "sandbox": {
            "enabled": True,
            "failIfUnavailable": True,
            "autoAllowBashIfSandboxed": True,
            "allowUnsandboxedCommands": False,
            "excludedCommands": [],
            "filesystem": {"denyRead": deny_read, "allowRead": allowed, "allowWrite": allowed, "denyWrite": list(SCRATCH_DENY_WRITE)},
            "network": {"strictAllowlist": True, "allowedDomains": []},
        },
        "permissions": {
            "allow": list(grant.allow),
            "additionalDirectories": folders[1:],
            "blockReadsOutsideWorkingDirectories": True,
            "deny": ["WebFetch", "WebSearch"],
        },
    }


def confinement_problems(settings: dict, grant: Any, *, work_root: Any = None, data_dir: Any = None, env_file: Any = None, call_tmp: str = "") -> list[str]:
    """Why these settings do not confine the shell of `grant` ([] when they do). Every line is one thing that is wrong; a caller refuses to start the call on any. `work_root` names the connector's temp work
    root when it is not the default one (then it must be denied too); `data_dir` and `env_file`, when given, are the app's data folder and secrets file (denied too, as are the grant's `private_paths`); `call_tmp`
    is the one folder besides the builder's own that may be allowed back."""
    problems: list[str] = []
    sandbox = settings.get("sandbox") if isinstance(settings, dict) else None
    perms = settings.get("permissions") if isinstance(settings, dict) else None
    if not isinstance(sandbox, dict) or not isinstance(perms, dict):
        return ["the settings have no sandbox or no permissions part"]
    fs = sandbox.get("filesystem") if isinstance(sandbox.get("filesystem"), dict) else {}
    net = sandbox.get("network")
    folders = [os.path.realpath(grant.cwd)] + [os.path.realpath(x) for x in grant.extra]
    for key, want in (("enabled", True), ("failIfUnavailable", True), ("autoAllowBashIfSandboxed", True), ("allowUnsandboxedCommands", False)):
        if sandbox.get(key) is not want:
            problems.append(f"sandbox.{key} is not {str(want).lower()}")
    if sandbox.get("excludedCommands") != []:
        problems.append("sandbox.excludedCommands is not empty")
    deny_read = fs.get("denyRead") if isinstance(fs.get("denyRead"), list) else []
    if "~/" not in deny_read:
        problems.append("the home folder is not denied for reading")
    if os.path.realpath(grant.root) not in deny_read:
        problems.append("the run folder is not denied for reading")
    for secret in (*SECRET_DIRS, *SECRET_FILES):
        if secret not in deny_read:
            problems.append(f"{secret} is not denied for reading")
    for named, place in (("the app's data folder", data_dir), ("the app's secrets file", env_file), *(("a sign-in folder", p) for p in getattr(grant, "private_paths", ()))):
        if place is not None and _real(place) not in deny_read:
            problems.append(f"{named} is not denied for reading")
    for place in scratch_places(work_root):
        if place not in deny_read:
            problems.append(f"{place} (the app's temp work root or shared scratch) is not denied for reading")
    deny_write = fs.get("denyWrite") if isinstance(fs.get("denyWrite"), list) else []
    for place in SCRATCH_DENY_WRITE:
        if place not in deny_write:
            problems.append(f"{place} (the program's shared scratch) is not denied for writing")
    allowed = folders + ([call_tmp] if call_tmp else [])
    if call_tmp:
        problems += _call_tmp_problems(call_tmp, [str(p) for p in deny_read], folders)
    if fs.get("allowRead") != allowed:
        problems.append("the folders allowed for reading are not the builder's own")
    if fs.get("allowWrite") != allowed:
        problems.append("the folders allowed for writing are not the builder's own")
    if net != {"strictAllowlist": True, "allowedDomains": []}:
        problems.append("the network is not closed (strictAllowlist with no domain)")
    deny = perms.get("deny") if isinstance(perms.get("deny"), list) else []
    for tool in ("WebFetch", "WebSearch"):
        if tool not in deny:
            problems.append(f"{tool} is not denied")
    allow = perms.get("allow") if isinstance(perms.get("allow"), list) else []
    if any(str(rule).split("(", 1)[0].strip() in ("WebFetch", "WebSearch") for rule in allow):
        problems.append("a web tool is allowed")
    if perms.get("blockReadsOutsideWorkingDirectories") is not True:
        problems.append("reads outside the working folder are not blocked")
    if not (getattr(grant, "sandbox", False) and getattr(grant, "sandbox_ready", False)):
        problems.append("the engine does not say the sandbox is on and ready")
    tools = tuple(getattr(grant, "tools", ()))
    if any(tool in tools for tool in ("WebFetch", "WebSearch")):
        problems.append("a web tool is offered")
    return problems


def srt_view(settings: dict) -> dict:
    """The filesystem and network parts of builder shell `settings` in the sandbox runtime's own settings shape: what the canary test hands to the bundled runtime (which the program embeds a copy of) to
    check, with a real sandbox, that these very settings confine a command."""
    sandbox = settings["sandbox"]
    return {"filesystem": dict(sandbox["filesystem"]), "network": {"allowedDomains": list(sandbox["network"]["allowedDomains"]), "deniedDomains": []}}
