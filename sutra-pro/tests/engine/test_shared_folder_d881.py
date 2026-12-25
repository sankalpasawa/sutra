"""D881: the shared library is ONE FOLDER of a larger repository (`shared-library/` of the Sutra repository), and a phone number is a finding.

Every item, name, login, run, number and secret here is made up. The "repository" is a bare git repository in a temp folder that also holds
made-up code beside the folder, and `gh` is never run: the login and the pull request are stand-ins. No network is used."""
import json
import os
from pathlib import Path

import pytest

from sutra_app.engine import shared_auto, shared_clean, shared_library, shared_repo, shared_share

from test_shared_after_run_d880 import ME, PR, RUN, branches, made, ref_of, run_template, tree_of
from test_shared_library import GIT, MADE_UP_SECRET, Shared, a_template, folder_of, run_git, rules, share_template, world  # noqa: F401  (`world` is a fixture)

pytestmark = pytest.mark.skipif(GIT is None, reason="git is not installed")
FOLDER = "shared-library"
CODE = ["README.md", "sutra-pro/sutra_app/made_up.py", "templates/website/section/not-the-library/v1/item.json"]      # the rest of the repository


class InFolder(Shared):
    """A made-up repository whose shared library is its folder `shared-library/`: the rest is code."""

    def __init__(self, root, library_json=True):
        super().__init__(root)
        (self.work / "library.json").unlink()
        self.top, self.lib = self.work, self.work / FOLDER
        for rel in CODE:
            path = self.top.joinpath(*rel.split("/"))
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("made-up code, not a shared item\n", encoding="utf-8")
        self.lib.mkdir()
        if library_json:
            (self.lib / "library.json").write_text(json.dumps({"schema": shared_library.SCHEMA}), encoding="utf-8")
        else:
            (self.lib / "notes.md").write_text("made up\n", encoding="utf-8")

    def item(self, *a, **kw):
        self.work = self.lib
        try:
            return super().item(*a, **kw)
        finally:
            self.work = self.top


def settings(data, shared, folder=FOLDER, **more):
    (data / shared_library.SETTINGS_FILE).write_text(json.dumps({"repo": shared.address, "folder": folder, **more}), encoding="utf-8")


@pytest.fixture
def desk(world, tmp_path, monkeypatch):  # noqa: F811
    L, _, data, library = world
    shared = InFolder(tmp_path / "sutra")
    shared.push()
    settings(data, shared)
    opened = []

    def no_gh(argv, timeout=0):
        raise AssertionError(f"a test ran {argv[0]}")
    monkeypatch.setattr(shared_share, "_run", no_gh)
    monkeypatch.setattr(shared_repo, "gh_login", lambda: ())

    def pr(address, branch, title, body):
        opened.append({"branch": branch, "title": title, "body": body})
        return PR
    return L, shared, data, library, opened, {"data_dir": str(data), "library": str(library), "who": lambda: ME, "names": [], "made_with": "0.0.0", "pr": pr}


@pytest.fixture(autouse=True)
def _root(tmp_path):
    (tmp_path / "sutra").mkdir(exist_ok=True)


def files_in(copy):
    return sorted(str(p.relative_to(copy)).replace(os.sep, "/") for p in Path(copy).rglob("*") if p.is_file() and ".git" not in p.relative_to(copy).parts)


def changed(shared, branch):
    return sorted(run_git(shared.bare, "diff", "--name-only", "main", branch).splitlines())


# ---- pull: the folder, and nothing else of the repository ----------------------------------------------------------------------
def test_the_copy_holds_the_folder_only_and_its_items_are_taken_and_nothing_beside_it_is_read(desk):
    L, shared, data, library, opened, kw = desk
    share_template(L, shared, a_template(L))
    shared.push()
    got = shared_library.sync(str(data), str(library))
    assert got["connected"] is True and got["error"] == "" and got["folder"] == FOLDER and got["counts"] == {"taken": 1, "shared": 0, "refused": 0}
    assert [r["key"] for r in got["items"]] == ["template/website/section/made-up-cafe-menu"], "the folder beside it that looks like an item is not one"
    base = f"{FOLDER}/templates/website/section/made-up-cafe-menu/v1/"
    assert files_in(shared_library.repo_dir(str(data))) == [f"{FOLDER}/library.json", base + "item.json", base + "spec.json"], "no file of the rest of the repository is on this computer"
    assert L.get("Made-up cafe menu@1", "website", "Section") is not None
    share_template(L, shared, a_template(L, name="Made-up opening hours", fact="made-up nine to five"))
    shared.push()
    again = shared_library.sync(str(data), str(library))
    assert again["counts"]["taken"] == 2 and again["error"] == "", "a later pull moves the same copy forward"


def test_a_copy_of_the_whole_repository_is_replaced_when_the_folder_is_set_and_the_other_way_round(desk):
    L, shared, data, library, opened, kw = desk
    copy = shared_library.repo_dir(str(data))
    settings(data, shared, folder="")
    assert shared_library.sync(str(data), str(library))["error"] == "" and "README.md" in files_in(copy), "without a folder the copy is the repository"
    settings(data, shared)
    assert shared_library.sync(str(data), str(library))["error"] == "" and files_in(copy) == [f"{FOLDER}/library.json"]
    settings(data, shared, folder="")
    shared_library.sync(str(data), str(library))
    assert "README.md" in files_in(copy)


def test_a_folder_with_other_files_and_no_library_json_is_said_and_nothing_is_taken_or_sent(world, tmp_path, monkeypatch):  # noqa: F811
    L, _, data, library = world
    shared = InFolder(tmp_path / "sutra", library_json=False)
    shared.push()
    monkeypatch.setattr(shared_repo, "gh_login", lambda: ())
    settings(data, shared)
    got = shared_library.sync(str(data), str(library))
    assert got["error"] == shared_library.NO_FOLDER and got["items"] == []
    t = made(L, "Made-up cafe menu", "made-up espresso")
    kw = {"data_dir": str(data), "library": str(library), "who": lambda: ME, "names": [], "pr": lambda *a: PR}
    sent = shared_share.send_many([ref_of(L, t)], "run-x", **kw)
    assert sent["ok"] is False and sent["refusal"] == shared_share.NO_LIBRARY and branches(shared) == ["main"]
    seen = shared_share.what("template", ref_of(L, t)[1], **{k: v for k, v in kw.items() if k != "pr"})
    assert shared_share.send("template", ref_of(L, t)[1], seen["digest"], **kw)["refusal"] == shared_share.NO_LIBRARY and branches(shared) == ["main"]


def test_the_first_send_starts_a_folder_that_is_not_in_the_repository_yet_and_still_touches_nothing_outside_it(world, tmp_path, monkeypatch):  # noqa: F811
    """The folder reaches the repository's main branch with this change, so the first share can come before it: that pull request then
    brings library.json with it, written exactly as the repository's own file is, so the two never conflict."""
    L, _, data, library = world
    shared = InFolder(tmp_path / "sutra")
    shared.push()
    monkeypatch.setattr(shared_repo, "gh_login", lambda: ())
    settings(data, shared, folder="new-library")
    assert shared_library.sync(str(data), str(library))["error"] == shared_library.NO_FOLDER
    t = made(L, "Made-up cafe menu", "made-up espresso")
    sent = shared_share.send_many([ref_of(L, t)], "run-x", data_dir=str(data), library=str(library), who=lambda: ME, names=[], pr=lambda *a: PR)
    base = "new-library/templates/website/section/made-up-cafe-menu/v1/"
    assert sent["ok"] is True and changed(shared, sent["branch"]) == ["new-library/library.json", base + "item.json", base + "spec.json"]
    ours = Path(__file__).resolve().parents[3] / FOLDER / "library.json"
    if ours.is_file():
        assert run_git(shared.bare, "show", f"{sent['branch']}:new-library/library.json") == ours.read_text(encoding="utf-8").strip(), "byte for byte the repository's own"
    run_git(shared.bare, "update-ref", "refs/heads/main", f"refs/heads/{sent['branch']}")
    assert shared_library.sync(str(data), str(library))["error"] == "", "once it is merged the folder is a shared library"


@pytest.mark.parametrize("folder", ["../outside", "a/../b", ".git", "a//b", "/a b", "a/b/c/d/e", "-x", "a..b"])
def test_a_folder_name_that_could_leave_the_repository_is_refused_before_git_runs(world, folder, monkeypatch):  # noqa: F811
    L, shared, data, library = world
    shared.push()
    settings(data, shared, folder=folder)
    monkeypatch.setattr(shared_repo, "git", lambda *a, **k: pytest.fail("git ran for a folder name that is refused"))
    got = shared_library.sync(str(data), str(library))
    assert got["connected"] is False and got["error"] == "The shared library's folder is not a name this app can use." and got["folder"] == ""
    assert shared_repo.sync(shared.address, str(data / "copy"), folder)["ok"] is False
    assert shared_library.items_dir(str(data)) == shared_library.repo_dir(str(data)), "a refused name is never joined to a path"


# ---- send: one branch, one pull request, the folder only -----------------------------------------------------------------------
def test_a_runs_templates_go_as_one_branch_and_one_pull_request_that_touch_the_folder_only_and_nothing_is_merged(desk):
    L, shared, data, library, opened, kw = desk
    settings(data, shared, share_after_run=True)
    made(L, "Made-up cafe menu", "made-up espresso")
    run_template(L)
    before = tree_of(shared, "main")
    row = shared_auto.after_run(str(data), str(library), RUN, made_with="0.0.0", who=kw["who"], names=[], pr=kw["pr"])
    assert row["ok"] is True and row["pr"] == PR and row["branch"] == "share/run-" + RUN and len(row["sent"]) == 2
    assert branches(shared) == ["main", row["branch"]] and tree_of(shared, "main") == before, "the app never merges"
    assert changed(shared, row["branch"]) == [
        f"{FOLDER}/run-templates/made-up-cafe-site/v1/item.json", f"{FOLDER}/run-templates/made-up-cafe-site/v1/template.json",
        f"{FOLDER}/templates/website/section/made-up-cafe-menu/v1/item.json", f"{FOLDER}/templates/website/section/made-up-cafe-menu/v1/spec.json"]
    assert run_git(shared.bare, "diff", "--name-status", "main", row["branch"]).count("A\t") == 4, "files are added; none of the repository is changed or removed"
    assert run_git(shared.bare, "rev-list", "--count", f"main..{row['branch']}") == "1" and len(opened) == 1 and opened[0]["branch"] == row["branch"]
    assert files_in(Path(shared_library.repo_dir(str(data)))) == [f"{FOLDER}/library.json"], "the copy on this computer is not written by a share"


def test_one_template_shared_by_hand_also_goes_into_the_folder_only(desk):
    L, shared, data, library, opened, kw = desk
    t, _, _ = L.store(a_template(L))
    ref = ref_of(L, t)[1]
    seen = shared_share.what("template", ref, **{k: v for k, v in kw.items() if k != "pr"})
    done = shared_share.send("template", ref, seen["digest"], **kw)
    base = f"{FOLDER}/templates/website/section/made-up-cafe-menu/v1/"
    assert done["ok"] is True and changed(shared, done["branch"]) == [base + "item.json", base + "spec.json"]


def test_what_one_computer_sent_is_taken_by_another_once_a_person_merged_it(desk, tmp_path, monkeypatch):
    L, shared, data, library, opened, kw = desk
    mine = made(L, "Made-up cafe menu", "made-up espresso")
    row = shared_auto.after_run(str(data), str(library), RUN, who=kw["who"], names=[], pr=kw["pr"])
    assert row["ok"] is True
    other, theirs = tmp_path / "other", tmp_path / "other" / "library"
    theirs.mkdir(parents=True)
    settings(other, shared)
    monkeypatch.setenv("J2_LIBRARY_DIR", str(theirs))
    assert shared_library.sync(str(other), str(theirs))["counts"]["taken"] == 0, "an open pull request gives another computer nothing"
    run_git(shared.bare, "update-ref", "refs/heads/main", f"refs/heads/{row['branch']}")            # the review: a person merges the pull request
    got = shared_library.sync(str(other), str(theirs))
    assert got["counts"] == {"taken": 1, "shared": 0, "refused": 0} and got["items"][0]["author"] == ME
    assert L.get("Made-up cafe menu@1", "website", "Section").compute_sha() == mine.compute_sha()
    assert shared_auto.run_refs(str(other), str(theirs), RUN) == [], "it is never sent back"


def test_over_a_real_transport_the_copy_is_one_commit_deep_without_the_other_files_and_still_pulls_and_sends(desk, tmp_path, monkeypatch):
    """A path on this computer is cloned whole whatever is asked (git ignores the depth and the filter for it). `file://` is served as GitHub
    serves https: this is the one test where the copy really is shallow and partial, for the pull, the later pull and the push."""
    L, shared, data, library, opened, kw = desk
    run_git(shared.bare, "config", "uploadpack.allowFilter", "true")
    run_git(shared.bare, "config", "uploadpack.allowAnySHA1InWant", "true")
    (shared.top / "sutra-pro" / "big.bin").write_bytes(os.urandom(300_000))
    shared.push("made-up large file beside the library")
    shared.address = "file://" + str(shared.bare)
    settings(data, shared)
    assert shared_library.sync(str(data), str(library))["error"] == ""
    copy = shared_library.repo_dir(str(data))
    assert run_git(copy, "rev-list", "--count", "HEAD") == "1" and files_in(copy) == [f"{FOLDER}/library.json"]
    packed = sum(p.stat().st_size for p in Path(copy, ".git").rglob("*") if p.is_file())
    assert packed < 150_000, "the large file beside the folder was never downloaded"
    share_template(L, shared, a_template(L, name="Made-up opening hours", fact="made-up nine to five"))
    shared.push()
    assert shared_library.sync(str(data), str(library))["counts"]["taken"] == 1, "a later pull fast-forwards the shallow copy"
    made(L, "Made-up cafe menu", "made-up espresso")
    row = shared_auto.after_run(str(data), str(library), RUN, who=kw["who"], names=[], pr=kw["pr"])
    assert row["ok"] is True and run_git(shared.bare, "rev-list", "--count", f"main..{row['branch']}") == "1"
    assert changed(shared, row["branch"]) == [f"{FOLDER}/templates/website/section/made-up-cafe-menu/v1/item.json", f"{FOLDER}/templates/website/section/made-up-cafe-menu/v1/spec.json"]


# ---- the cleaning check still runs first, and a phone number is a finding -----------------------------------------------------
@pytest.mark.parametrize("fact, rule", [
    ("the key is " + MADE_UP_SECRET, "secret"),
    ("kept at /Users/someone/made-up/menu.txt", "home-path"),
    ("write to owner@made-up-cafe.com", "email"),
    ("call +91 98765 43210", "phone"),
])
def test_an_item_with_a_secret_a_home_path_an_email_or_a_phone_number_never_reaches_the_repository(desk, fact, rule):
    L, shared, data, library, opened, kw = desk
    bad, good = made(L, "Made-up cafe menu", fact), made(L, "Made-up opening hours", "made-up nine to five")
    seen = shared_share.what("template", ref_of(L, bad)[1], **{k: v for k, v in kw.items() if k != "pr"})
    assert seen["ok"] is False and {f["rule"] for f in seen["findings"]} == {rule} and fact not in json.dumps(seen), "a finding names the rule, never what was found"
    assert shared_share.send("template", ref_of(L, bad)[1], seen["digest"], **kw)["ok"] is False and branches(shared) == ["main"] and opened == []
    got = shared_share.send_many([ref_of(L, bad), ref_of(L, good)], "mixed", **kw)
    assert got["ok"] is True and [i["name"] for i in got["sent"]] == ["Made-up opening hours"] and [s["name"] for s in got["skipped"]] == ["Made-up cafe menu"]
    assert not [n for n in changed(shared, got["branch"]) if "made-up-cafe-menu" in n]
    assert fact not in run_git(shared.bare, "log", "-p", "--all")
    alone = shared_share.send_many([ref_of(L, bad)], "alone", **kw)
    assert alone["ok"] is False and alone["branch"] is None and branches(shared) == ["main", got["branch"]]


@pytest.mark.parametrize("text", ["+91 98765 43210", "+919876543210", "+1 (415) 556-2671", "+44 20 7946 0958", "415-556-2671", "(415) 556 2671", "415.556.2671",
                                  "98765 43210", "9876543210", "98765-43210", "tel:+4930901820"])
def test_a_phone_number_is_a_finding_however_it_is_written(tmp_path, text):
    root = folder_of(tmp_path, {"item.json": "{}", "files/notes.md": f"line one\nCall {text} today.\n"})
    assert shared_clean.check(str(root), "program") == [{"file": "files/notes.md", "line": 2, "rule": "phone", "words": "a phone number"}]
    assert text not in shared_clean.refusal(shared_clean.check(str(root), "program"))


@pytest.mark.parametrize("text", ["lines 10008-10009", "+1035 -197 lines", "on 2026-12-24 at 09:15:30", "run j2-20261224-062307-fb2f", "version 1.20.300", "about 1250000 rupees",
                                  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", "port 8780 and 127.0.0.1", "call +1 415 555 0134", "call 555-0100",
                                  "+91 00000 00000", "order 12345 67890"])
def test_a_number_that_is_not_a_phone_number_and_a_made_up_one_pass(tmp_path, text):
    root = folder_of(tmp_path, {"item.json": "{}", "files/notes.md": text + "\n"})
    assert shared_clean.check(str(root), "program") == []


def test_a_pulled_item_with_a_phone_number_is_refused_too(desk):
    L, shared, data, library, opened, kw = desk
    share_template(L, shared, a_template(L, fact="call 98765 43210"))
    shared.push()
    got = shared_library.sync(str(data), str(library))
    assert got["counts"] == {"taken": 0, "shared": 0, "refused": 1} and "a phone number" in got["items"][0]["why"]


# ---- the folder in this repository ------------------------------------------------------------------------------------------
def test_this_repository_has_the_folder_with_its_library_json_and_every_item_in_it_passes():
    top = Path(__file__).resolve().parents[3]
    if not (top / ".git").exists():
        pytest.skip("not the Sutra repository (an sdist, a copy)")
    lib = top / FOLDER
    assert shared_library.is_library(str(lib)), "shared-library/library.json is what makes the folder a shared library"
    assert [r for r in shared_library.read_items(str(lib)) if r["problem"]] == []
