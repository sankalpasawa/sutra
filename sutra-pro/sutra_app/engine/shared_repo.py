"""The shared repository of the central library, as a read-only copy on this computer (D501). Sutra's own module.

The central library is a git repository that every computer pulls. This module keeps one clone of it and only ever moves
that clone forward; it never commits, never pushes and never changes a file in it.

    sync(address, dest)  -> {"ok", "changed", "commit", "error"}
        no clone yet            `git clone` into a new folder beside `dest`, then put in place
        a clone of `address`    `git fetch`, then a fast-forward only; a history that was rewritten is refused and the last
                                copy stays
        a clone of another      a fresh clone of the new address replaces it
    sync(address, dest, folder)   D881: the shared library is ONE FOLDER of a larger repository (`shared-library/` of the Sutra
                                repository). The copy then holds that folder and nothing else of the repository: one commit deep,
                                files fetched for that folder only (a sparse checkout of a partial clone), so a large repository
                                costs a small download. A copy made for another folder, or for the whole repository, is replaced.
    fetch_copy(address, into, folder)   one such clone into an empty or new folder: (git's exit code, its error text), as `git`
                                answers. A share works in one.
    folder_problem(f)    -> plain words when `f` is not a folder name this module will read, else ""
    head(dest)           -> the commit the copy is at, or None
    address_problem(a)   -> plain words when `a` is not an address this module will pull, else ""
    shown(address)       -> the address as a page may show it (never a password: an address that holds one is refused anyway)

Every failure is an answer, never an exception: git is not installed, the computer is offline, the address is wrong, access
is refused, it took too long. The copy a failed sync leaves is the last good one. git is run with prompts off (a missing
login fails at once instead of waiting for a person), without hooks, without submodules, and with links checked out as plain
text files, so nothing in a pulled repository runs or points anywhere.

The login (D880): git runs without the computer's system settings, and on a Mac the only saved GitHub login is often there (Apple's
git names the keychain helper in its own system file). So for github.com git is also given `gh`'s login, when `gh` is installed:
`gh auth git-credential` answers with the account `gh` is signed in as, which is the account a share is made with. Nothing is
stored or printed by this module, and an address on another host is asked nothing new.
"""
import os
import re
import shlex
import shutil
import subprocess
import tempfile

__all__ = ["TIMEOUT_S", "Result", "sync", "head", "address_problem", "folder_problem", "fetch_copy", "shown", "git"]

TIMEOUT_S = 60
# never asks, never runs a hook, never follows a link or a submodule
CONFIG = ("-c", "core.hooksPath=/dev/null", "-c", "core.symlinks=false", "-c", "submodule.recurse=false", "-c", "credential.interactive=false",
          "-c", "protocol.ext.allow=never", "-c", "advice.detachedHead=false")
WITH_LOGIN = re.compile(r"^(?:[a-z][a-z0-9+.-]*://[^/@\s]*:[^/@\s]*@|https://[^/@\s]*@)", re.IGNORECASE)      # scheme://user:password@host, and any login in an https address: https://<token>@host
FOLDER = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}(?:/[A-Za-z0-9][A-Za-z0-9_.-]{0,79}){0,3}")      # a folder of the repository, at most four deep; no part starts with a dot
FOLDER_KEY = "sutra.folder"                 # the copy's own record of which folder it was made for
ALLOWED = re.compile(r"^(?:https://|ssh://|git@[A-Za-z0-9.-]+:|file://|/|[A-Za-z]:[\\/])")      # https, ssh, and a folder on this computer


def Result(ok, changed=False, commit=None, error=""):
    return {"ok": bool(ok), "changed": bool(changed), "commit": commit, "error": error}


def address_problem(address):
    a = str(address or "").strip()
    if not a:
        return "No shared library is set."
    if len(a) > 500 or any(c in a for c in "\n\r\t\x00") or a.startswith("-"):
        return "The shared library's address is not one this app can use."
    if WITH_LOGIN.match(a):
        return "The shared library's address holds a password or a token. Use the address without it; git uses your own login."
    if not ALLOWED.match(a):
        return "The shared library's address must be an https or ssh address, or a folder on this computer."
    return ""


def folder_problem(folder):
    f = str(folder or "")
    if f and (not FOLDER.fullmatch(f) or ".." in f):
        return "The shared library's folder is not a name this app can use."
    return ""


def shown(address):
    a = str(address or "").strip()
    return "" if address_problem(a) else a


def _env():
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update({"GIT_TERMINAL_PROMPT": "0", "GIT_ASKPASS": "", "SSH_ASKPASS": "", "GCM_INTERACTIVE": "never", "LC_ALL": "C",
                "GIT_CONFIG_NOSYSTEM": "1", "GIT_SSH_COMMAND": "ssh -oBatchMode=yes -oConnectTimeout=15"})
    return env


def gh_login():
    """The git settings that let `gh` answer for github.com, or () when `gh` is not installed (D880). A test replaces this."""
    gh = shutil.which("gh")
    if gh is None:
        return ()
    return ("-c", f"credential.https://github.com.helper=!{shlex.quote(gh)} auth git-credential")


def git(args, cwd=None, timeout=TIMEOUT_S):
    """(exit code, stdout, stderr) of one git command; (None, "", why) when git is missing or the command took too long."""
    exe = shutil.which("git")
    if exe is None:
        return None, "", "missing"
    try:
        done = subprocess.run([exe, *CONFIG, *gh_login(), *args], cwd=cwd, env=_env(), capture_output=True, timeout=timeout, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return None, "", "timeout"
    except OSError:
        return None, "", "missing"
    return done.returncode, done.stdout.decode("utf-8", "replace").strip(), done.stderr.decode("utf-8", "replace").strip()


def _why(code, err):
    """Plain words for a git failure. git's own text is not passed on: it can hold an address or a login name."""
    low = (err or "").lower()
    if code is None:
        return "Git is not installed on this computer." if err == "missing" else "The shared library did not answer in time."
    if any(w in low for w in ("could not resolve host", "unable to access", "network is unreachable", "connection timed out", "could not connect",
                              "connection refused", "operation timed out")):
        return "The shared library could not be reached. This computer may be offline."
    if any(w in low for w in ("authentication failed", "permission denied", "could not read username", "terminal prompts disabled", "403", "401",
                              "repository not found", "access denied")):
        return "This computer has no access to the shared library. Sign in to GitHub (gh auth login) with an account that can read it."
    if any(w in low for w in ("does not appear to be a git repository", "not a git repository", "does not exist", "no such file or directory")):
        return "There is no shared library at that address."
    if "not possible to fast-forward" in low or "diverging" in low or "refusing to merge" in low:
        return "The shared library's history was rewritten, so it was not taken. The last copy is kept."
    return "The shared library could not be pulled."


def head(dest):
    if not os.path.isdir(os.path.join(dest, ".git")):
        return None
    code, out, _ = git(["rev-parse", "HEAD"], cwd=dest)
    return out if code == 0 and re.fullmatch(r"[0-9a-f]{40,64}", out) else None


def _origin(dest):
    code, out, _ = git(["config", "--get", "remote.origin.url"], cwd=dest)
    return out if code == 0 else None


def _folder(dest):
    code, out, _ = git(["config", "--get", FOLDER_KEY], cwd=dest)
    return out if code == 0 else ""


def fetch_copy(address, into, folder=""):
    """Clone `address` into `into` (empty, or not there yet): (exit code, error text) as `git` answers, 0 when it is there. With
    `folder` (D881) the clone is one commit deep and holds that folder only: the sparse patterns are written by hand, so any git
    that knows a sparse checkout does it."""
    if not folder:
        code, _, err = git(["clone", "--quiet", "--no-tags", "--single-branch", "--no-recurse-submodules", "--", address, into])
        return code, err
    code, _, err = git(["clone", "--quiet", "--no-tags", "--single-branch", "--no-recurse-submodules", "--depth", "1", "--filter=blob:none", "--no-checkout",
                        "--", address, into])
    if code != 0:
        return code, err
    for step in (["config", "core.sparseCheckout", "true"], ["config", "core.sparseCheckoutCone", "false"], ["config", FOLDER_KEY, folder]):
        code, _, err = git(step, cwd=into)
        if code != 0:
            return code, err
    try:
        os.makedirs(os.path.join(into, ".git", "info"), exist_ok=True)
        with open(os.path.join(into, ".git", "info", "sparse-checkout"), "w", encoding="utf-8") as f:
            f.write(f"/{folder}/\n")
    except OSError:
        return 1, ""
    code, _, err = git(["read-tree", "-mu", "HEAD"], cwd=into)
    return code, err


def _clone(address, dest, folder=""):
    parent = os.path.dirname(os.path.abspath(dest))
    os.makedirs(parent, exist_ok=True)
    fresh = tempfile.mkdtemp(dir=parent, prefix=".clone-")
    try:
        code, err = fetch_copy(address, fresh, folder)
        if code != 0:
            return Result(False, error=_why(code, err))
        commit = head(fresh)
        if commit is None:
            return Result(False, error="The shared library is empty.")
        old = None
        if os.path.exists(dest):
            old = tempfile.mkdtemp(dir=parent, prefix=".old-")
            os.rmdir(old)
            os.replace(dest, old)
        os.replace(fresh, dest)
        if old:
            shutil.rmtree(old, ignore_errors=True)
        return Result(True, changed=True, commit=commit)
    finally:
        shutil.rmtree(fresh, ignore_errors=True)


def sync(address, dest, folder=""):
    """Bring the copy at `dest` up to the shared repository at `address`, or to its one folder `folder`. See the module's words."""
    problem = address_problem(address) or folder_problem(folder)
    if problem:
        return Result(False, commit=head(dest), error=problem)
    address = str(address).strip()
    before = head(dest)
    folder = str(folder or "")
    if before is None or _origin(dest) != address or _folder(dest) != folder:
        got = _clone(address, dest, folder)
        return got if got["ok"] else Result(False, commit=before, error=got["error"])
    code, _, err = git(["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "origin"], cwd=dest)
    if code != 0:
        return Result(False, commit=before, error=_why(code, err))
    code, _, err = git(["merge", "--quiet", "--ff-only", "FETCH_HEAD"], cwd=dest)
    if code != 0:
        return Result(False, commit=before, error=_why(code, err or "not possible to fast-forward"))
    after = head(dest)
    return Result(True, changed=after != before, commit=after)
