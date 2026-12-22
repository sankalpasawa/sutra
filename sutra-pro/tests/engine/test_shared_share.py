"""The central library's share half (D501): `engine/shared_share.py`.

Every item, name, login and secret here is made up. The "shared repository" is a bare git repository in a temp folder and `gh` is never run:
the login and the pull request are stand-ins. No network is used."""
import json
import os

import pytest

from sutra_app.engine import shared_library, shared_share

from test_shared_library import GIT, MADE_UP_SECRET, run_git, world  # noqa: F401  (`world` is a fixture)

pytestmark = pytest.mark.skipif(GIT is None, reason="git is not installed")
ME = "made-up-sharer"


@pytest.fixture
def desk(world, monkeypatch):  # noqa: F811
    """(None, shared, data, library, opened, kw): `opened` collects the pull requests a share would open; `kw` are the stand-ins every call gets."""
    L, shared, data, library = world
    shared.push()
    opened = []

    def no_gh(argv, timeout=0):
        raise AssertionError(f"a test ran {argv[0]}")
    monkeypatch.setattr(shared_share, "_run", no_gh)

    def pr(address, branch, title, body):
        opened.append({"address": address, "branch": branch, "title": title, "body": body})
        return "https://github.com/made-up/library/pull/7"
    kw = {"data_dir": str(data), "library": str(library), "who": lambda: ME, "names": [], "made_with": "0.0.0"}
    return L, shared, data, library, opened, {**kw, "pr": pr}


def check(kw, kind, ref, **over):
    return shared_share.what(kind, ref, **{k: v for k, v in {**kw, **over}.items() if k != "pr"})


def branches(shared):
    return sorted(line.split("refs/heads/")[1] for line in run_git(shared.bare, "for-each-ref", "--format=%(refname)", "refs/heads").splitlines())


def tree_of(shared, branch):
    return sorted(run_git(shared.bare, "ls-tree", "-r", "--name-only", branch).splitlines())


# ---- the checks every share passes (D785, F1: shown with a program, the one kind left) ---------------------------------------------
def put(run, text):
    (run / "made_up_digest" / "tool.py").write_text(text, encoding="utf-8")
# D785: test_a_clean_template_is_shown_then_sent_as_a_branch_and_a_pull_request_and_nothing_is_merged retired: the template and run-template kinds went with the template library (D785, F1); a program's share, its next version and what it leaves out are test_a_program_shares_its_code_and_tests_only_and_lists_what_it_leaves_out


# D785: test_what_was_shared_is_taken_by_another_computer_once_it_is_merged retired: the template and run-template kinds went with the template library (D785, F1); a program's share, its next version and what it leaves out are test_a_program_shares_its_code_and_tests_only_and_lists_what_it_leaves_out


# D785: test_a_change_is_a_new_version_and_a_new_branch retired: the template and run-template kinds went with the template library (D785, F1); a program's share, its next version and what it leaves out are test_a_program_shares_its_code_and_tests_only_and_lists_what_it_leaves_out


@pytest.mark.parametrize("fact, rule", [
    ("made-up key " + MADE_UP_SECRET, "secret"),
    ("saved under /Users/someone/made-up/menu", "home-path"),
    ("write to someone@made-up-company.io", "email"),
])
def test_a_share_with_a_secret_a_home_path_or_an_email_is_refused_and_nothing_is_sent(program, fact, rule):
    (_, shared, data, library, opened, _), run, ref, kw = program
    put(run, f"NOTE = '{fact}'\n")
    seen = check(kw, "program", ref)
    assert seen["ok"] is False and {f["rule"] for f in seen["findings"]} == {rule} and {f["file"] for f in seen["findings"]} == {"files/tool.py"}
    assert seen["refusal"].startswith("files/tool.py") and MADE_UP_SECRET not in json.dumps(seen) and "someone" not in json.dumps(seen)
    done = shared_share.send("program", ref, seen["digest"], **kw)
    assert done["ok"] is False and done["branch"] is None and done["pr"] is None and {f["rule"] for f in done["findings"]} == {rule}
    assert branches(shared) == ["main"] and opened == [] and os.listdir(data / "library-shared" / "outbox") == []


def test_a_name_this_computer_knows_and_an_app_secret_value_are_refused(program):
    (_, shared, data, library, opened, _), run, ref, kw = program
    put(run, "NOTE = 'made for Madeup Person with made-up-app-value-9'\n")
    assert check(kw, "program", ref)["ok"] is True, "nothing here knows the name or the value"
    named = check(kw, "program", ref, names=["Madeup Person"])
    assert {f["rule"] for f in named["findings"]} == {"name"}
    valued = check(kw, "program", ref, redact=lambda text: text.replace("made-up-app-value-9", "[redacted]"))
    assert {f["rule"] for f in valued["findings"]} == {"secret"}
    assert shared_share.send("program", ref, named["digest"], **{**kw, "names": ["Madeup Person"]})["branch"] is None and branches(shared) == ["main"]


def test_what_is_sent_is_what_was_seen(program):
    (_, shared, data, library, opened, _), run, ref, kw = program
    for digest in ("", None, "0" * 64, 7):
        done = shared_share.send("program", ref, digest, **kw)
        assert done["ok"] is False and done["refusal"] == "The item changed since you looked. Look at what will be shared again." and done["branch"] is None
    assert branches(shared) == ["main"] and opened == []


def test_without_a_shared_library_gh_or_reach_nothing_is_prepared(program):
    (_, shared, data, library, opened, _), run, ref, kw = program
    assert check(kw, "program", ref, who=lambda: None) == {"ok": False, "findings": [],
                                                          "refusal": "To share, GitHub's command line tool must be installed and signed in. Run: gh auth login"}
    assert check(kw, "program", ref, pull=lambda a, d: {"ok": False, "changed": False, "commit": None, "error": "The shared library could not be reached. This computer may be offline."})["refusal"].startswith("The shared library could not be reached")
    template = {"artifact": "website", "section": "section", "slug": "made-up-menu", "version": 1}      # D785 (F1): the template kinds went
    for bad_kind, bad_ref in (("template", template), ("run-template", {"id": "no-such"}), ("made-up", ref), ("program", None), ("program", {}),
                              ("program", {"run": "j2-20990101-000000-0000", "type": "x"})):
        assert check(kw, bad_kind, bad_ref)["refusal"] == "This item is not in this library.", (bad_kind, bad_ref)
    (data / shared_library.SETTINGS_FILE).unlink()
    assert check(kw, "program", ref)["refusal"] == "No shared library is set."
    assert shared_share.send("program", ref, "x", **kw) == {"ok": False, "refusal": "No shared library is set.", "findings": [], "branch": None, "pr": None, "note": ""}
    assert branches(shared) == ["main"] and opened == []


def test_a_pull_request_that_cannot_be_opened_still_says_where_the_branch_is(program):
    (_, shared, data, library, opened, _), run, ref, kw = program
    seen = check(kw, "program", ref)
    done = shared_share.send("program", ref, seen["digest"], **{**kw, "pr": lambda *a: None})
    assert done["ok"] is True and done["pr"] is None and done["branch"] in branches(shared)
    assert done["note"] == "The branch was pushed. The shared library is not on GitHub, so there is no pull request to open: branch share/program-made-up-digest-v1."
    assert shared_share.github_repo("https://github.com/made-up/library.git") == "made-up/library" and shared_share.github_repo("git@github.com:made-up/library") == "made-up/library"
    assert shared_share.github_repo(shared.address) is None and shared_share.github_repo("https://made-up.example/a/b") is None


def test_a_branch_that_cannot_be_pushed_is_said_in_plain_words(program):
    (_, shared, data, library, opened, _), run, ref, kw = program
    seen = check(kw, "program", ref)
    hook = shared.bare / "hooks" / "pre-receive"
    hook.write_text("#!/bin/sh\nexit 1\n", encoding="utf-8")                           # the shared repository refuses the push: no write access
    os.chmod(hook, 0o755)
    done = shared_share.send("program", ref, seen["digest"], **kw)
    assert done["ok"] is False and done["branch"] is None and "no write access" in done["refusal"] and opened == [] and branches(shared) == ["main"]


# D785: test_a_run_template_names_its_section_template_by_its_shared_number_and_waits_for_it_to_be_shared retired: the template and run-template kinds went with the template library (D785, F1); a program's share, its next version and what it leaves out are test_a_program_shares_its_code_and_tests_only_and_lists_what_it_leaves_out


# ---- a program -----------------------------------------------------------------------------------------------------------------
@pytest.fixture
def program(desk, tmp_path, monkeypatch):
    """A made-up run that built a program: its folder holds code, a test, notes, data, a log and a picture."""
    L, shared, data, library, opened, kw = desk
    runs = tmp_path / "team" / "runs"
    run = runs / "j2-20260101-000000-0000"
    files = {"tool.py": "print('made up')\n", "test_tool.py": "assert True\n", "notes.md": "# Made-up notes\n", "data.csv": "a,b\n1,2\n", "out.log": "made-up log\n",
             "pic.png": b"\x89PNG\x00made-up", "nested/helper.py": "x = 1\n"}
    for rel, text in files.items():
        path = run / "made_up_digest" / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text if isinstance(text, bytes) else text.encode("utf-8"))
    listing = {"folder": "made_up_digest", "files": [{"path": rel} for rel in sorted(files)]}
    monkeypatch.setattr(shared_share.run_shelf, "run_artifacts", lambda d: [{"type": "made-up-kind", "listing": listing}] if os.path.abspath(d) == str(run) else [])
    from sutra_app.engine import views
    monkeypatch.setattr(views.j2_artifacts, "served", lambda d, name: os.path.join(d, name) if os.path.isfile(os.path.join(d, name)) else None)
    forms = {"made-up-kind": "made-up-program-form", "made-up-page": "made-up-website-form"}      # the run's own forms (views.run_forms)
    monkeypatch.setattr(views, "run_forms", lambda d: forms if os.path.abspath(d) == str(run) else {})
    monkeypatch.setattr(views, "is_program_form", lambda form: form == "made-up-program-form")
    return desk, run, {"run": run.name, "type": "made-up-kind"}, {**kw, "runs_dir": str(runs)}


def test_a_program_shares_its_code_and_tests_only_and_lists_what_it_leaves_out(program):
    (L, shared, data, library, opened, _), run, ref, kw = program
    seen = check(kw, "program", ref)
    assert seen["ok"] is True and seen["key"] == "program/made-up-digest" and seen["version"] == 1 and seen["name"] == "made_up_digest"
    assert [f["path"] for f in seen["files"]] == ["files/nested/helper.py", "files/notes.md", "files/test_tool.py", "files/tool.py"]
    assert seen["left_out"] == ["data.csv", "out.log", "pic.png"], "data, logs and pictures stay on this computer"
    done = shared_share.send("program", ref, seen["digest"], **kw)
    base = "programs/made-up-digest/v1/"
    assert done["ok"] and tree_of(shared, done["branch"]) == ["library.json", base + "files/nested/helper.py", base + "files/notes.md", base + "files/test_tool.py",
                                                              base + "files/tool.py", base + "item.json"]
    run_git(shared.bare, "update-ref", "refs/heads/main", f"refs/heads/{done['branch']}")
    assert check(kw, "program", ref)["already"] == 1
    (run / "made_up_digest" / "tool.py").write_text("print('changed')\n", encoding="utf-8")
    assert check(kw, "program", ref)["version"] == 2, "a change is a new version"


def test_only_a_program_is_shared_as_a_program_never_a_website_or_notes_with_a_file_list(program, monkeypatch):
    """D500's is_program: an artifact with a file list whose form makes no program (a website, a folder of notes) is refused, and nothing is sent."""
    (L, shared, data, library, opened, _), run, ref, kw = program
    listing = {"folder": "made_up_digest", "files": [{"path": "tool.py"}, {"path": "test_tool.py"}]}
    monkeypatch.setattr(shared_share.run_shelf, "run_artifacts", lambda d: [{"type": t, "listing": listing} for t in ("made-up-kind", "made-up-page", "made-up-unknown")])
    for bad in ({**ref, "type": "made-up-page"}, {**ref, "type": "made-up-unknown"}):
        seen = check(kw, "program", bad)
        assert seen["refusal"] == shared_share.NOT_A_PROGRAM and not seen.get("files"), bad
        assert shared_share.send("program", bad, seen.get("digest") or "x", **kw)["branch"] is None
    assert branches(shared) == ["main"]
    assert check(kw, "program", ref)["ok"] is True      # the program's own row is shared as before


def test_a_program_with_a_secret_or_a_file_that_points_outside_the_run_is_not_shared(program, tmp_path):
    (L, shared, data, library, opened, _), run, ref, kw = program
    (run / "made_up_digest" / "tool.py").write_text("KEY = '" + MADE_UP_SECRET + "'\n", encoding="utf-8")
    seen = check(kw, "program", ref)
    assert seen["ok"] is False and [(f["file"], f["rule"]) for f in seen["findings"]] == [("files/tool.py", "secret")]
    assert shared_share.send("program", ref, seen["digest"], **kw)["branch"] is None and branches(shared) == ["main"]
    (run / "made_up_digest" / "tool.py").write_text("print('made up')\n", encoding="utf-8")
    outside = tmp_path / "outside.py"
    outside.write_text("print('not the run')\n", encoding="utf-8")
    (run / "made_up_digest" / "nested" / "helper.py").unlink()
    (run / "made_up_digest" / "nested" / "helper.py").symlink_to(outside)
    seen = check(kw, "program", ref)
    assert seen["ok"] is True and "files/nested/helper.py" not in [f["path"] for f in seen["files"]] and "nested/helper.py" in seen["left_out"], "a link out of the run folder is never read"
    assert check(kw, "program", {**ref, "run": "../x"})["refusal"] == "This item is not in this library."
    assert check({**kw, "runs_dir": None}, "program", ref)["refusal"] == "This item is not in this library."


def test_gh_is_asked_for_the_login_and_the_pull_request_with_no_prompt(monkeypatch):
    calls = []

    def fake(argv, timeout=0):
        calls.append(argv)
        return (0, "made-up-sharer") if argv[:3] == ["gh", "api", "user"] else (0, "Creating pull request\nhttps://github.com/made-up/library/pull/9")
    monkeypatch.setattr(shared_share, "_run", fake)
    assert shared_share.login() == "made-up-sharer"
    assert shared_share.open_pr("https://github.com/made-up/library", "share/x-v1", "A title", "A body") == "https://github.com/made-up/library/pull/9"
    assert calls == [["gh", "api", "user", "--jq", ".login"],
                     ["gh", "pr", "create", "--repo", "made-up/library", "--head", "share/x-v1", "--title", "A title", "--body", "A body"]]
    monkeypatch.setattr(shared_share, "_run", lambda argv, timeout=0: (None, ""))
    assert shared_share.login() is None and shared_share.open_pr("https://github.com/made-up/library", "b", "t", "b") is None
    monkeypatch.setattr(shared_share, "_run", lambda argv, timeout=0: (0, "not a login!"))
    assert shared_share.login() is None
