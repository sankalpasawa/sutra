"""The central library's pull half (D501): `engine/shared_clean.py`, `shared_repo.py`, `shared_library.py`.

Every item, name, address and secret here is made up. The "shared repository" is a bare git repository in a temp folder: no network is used."""
import hashlib
import json
import os
import shutil
import subprocess

import pytest

from sutra_app.engine import shared_clean, shared_library, shared_repo

GIT = shutil.which("git")
pytestmark = pytest.mark.skipif(GIT is None, reason="git is not installed")
AUTHOR = "made-up-maker"
MADE_UP_SECRET = "sk-" + "madeUpKeyForATest0123456789"            # the shape of a key, not a key
GIT_ENV = {"GIT_AUTHOR_NAME": "Made Up", "GIT_AUTHOR_EMAIL": "made-up@example.com", "GIT_COMMITTER_NAME": "Made Up",
           "GIT_COMMITTER_EMAIL": "made-up@example.com", "GIT_CONFIG_NOSYSTEM": "1", "GIT_TERMINAL_PROMPT": "0"}


def run_git(cwd, *args):
    env = {**{k: v for k, v in os.environ.items() if not k.startswith("GIT_")}, **GIT_ENV, "HOME": str(cwd)}
    done = subprocess.run([GIT, "-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false", *args], cwd=cwd, env=env, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
    return done.stdout.strip()


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Shared:
    """A made-up shared repository: a bare repository (`address`) and the working copy a maker pushes from."""

    def __init__(self, root):
        self.bare, self.work = root / "shared.git", root / "maker"
        self.bare.mkdir()
        run_git(self.bare, "init", "--bare", "--quiet")
        self.work.mkdir()
        run_git(self.work, "init", "--quiet")
        run_git(self.work, "remote", "add", "origin", str(self.bare))
        (self.work / "library.json").write_text(json.dumps({"schema": shared_library.SCHEMA}), encoding="utf-8")
        self.address = str(self.bare)

    def item(self, kind, parts, version, files, name=None, author=AUTHOR, record=True):
        top = shared_library.LAYOUT[kind][0]
        folder = self.work.joinpath(top, *parts, f"v{version}")
        for rel, text in files.items():
            path = folder.joinpath(*rel.split("/"))
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(text if isinstance(text, bytes) else (text if isinstance(text, str) else json.dumps(text, indent=1)).encode("utf-8"))
        if record:
            table = {rel: sha(folder.joinpath(*rel.split("/"))) for rel in files}
            (folder / "item.json").write_text(json.dumps({"schema": shared_library.ITEM_SCHEMA, "kind": kind, "name": name or parts[-1], "version": version,
                                                          "author": author, "made_with": "0.0.0", "files": table}, indent=1), encoding="utf-8")
        return folder

    def push(self, words="made-up change"):
        run_git(self.work, "add", "-A")
        run_git(self.work, "commit", "--quiet", "--allow-empty", "-m", words)
        run_git(self.work, "push", "--quiet", "--force", "origin", "HEAD:main")
        return run_git(self.work, "rev-parse", "HEAD")


@pytest.fixture
def world(tmp_path, monkeypatch):
    """(L, shared, data, library): J2's template library at a temp folder, a made-up shared repository, the app's data folder."""
    for key in [k for k in os.environ if k.startswith(("J2_", "STUDIO_", "GIT_"))] + [shared_library.ENV_NAME]:
        monkeypatch.delenv(key, raising=False)
    data, library = tmp_path / "data", tmp_path / "data" / "library"
    library.mkdir(parents=True)
    monkeypatch.setenv("J2_LIBRARY_DIR", str(library))
    from sutra_app.engine import j2_template_lib as L
    monkeypatch.setattr(L, "LOCK_WAIT_S", 0.5)
    shared = Shared(tmp_path)
    (data / shared_library.SETTINGS_FILE).write_text(json.dumps({"repo": shared.address}), encoding="utf-8")
    return L, shared, data, library


def a_template(L, name="Made-up cafe menu", fact="made-up espresso", version=1):
    """A specialised template as another computer's library holds it (D795: built from the generic by hand; the router that made them went)."""
    gen = L.generic("website", "Section")
    t = L.SpecialisedTemplate.model_validate({
        "name": name, "description": f"made from {fact}", "fields": [x.model_dump() for x in gen.fields], "objects": [o.model_dump() for o in gen.objects],
        "rules": [], "artifact": "website", "section": "Section", "kind": "specialised", "extends": L.generic_ref("website", "Section"), "version": version,
        "made_by": {"run": "r1", "workflow": "w1", "atom": "a1", "agent": "test"},
        "context": {"business_type": "cafe", "facts_used": [fact], "fingerprint": L.sha_of(fact)}})
    t.sha = t.compute_sha()
    return t


def share_template(L, shared, t, **over):
    spec = t.model_dump(exclude={"used_by"})
    return shared.item("template", [t.artifact, L.slug(t.section), L.slug(t.name)], t.version, {"spec.json": spec}, name=t.name, **over)


def a_run_template(L, tid="made-up-cafe-site", ref="Made-up cafe menu@1"):
    return {"schema": L.RUN_TEMPLATE_SCHEMA, "id": tid, "name": tid, "description": "", "business_type": "cafe", "made_from_run": "j2-20260101-000000-0000",
            "mock": True, "stages": ["website"],
            "workflows": [{"key": "W-1", "name": "The menu section", "stage": "website", "artifact": "website", "section": "Section",
                           "section_template": ref, "section_template_kind": "specialised", "depends_on": [], "covers": ["The menu is listed"],
                           "made_from": "W-1", "fix": False}],
            "facts_slots": [], "made_by": {}, "used_by": [], "created": ""}


def sync(world):
    _, _, data, library = world
    return shared_library.sync(str(data), str(library))


def by_key(status):
    return {f"{r['key']}@{r['version']}": r for r in status["items"]}


# ---- the cleaning check --------------------------------------------------------------------------------------------------------
def folder_of(tmp_path, files, kind="program"):
    root = tmp_path / "item"
    for rel, text in files.items():
        path = root.joinpath(*rel.split("/"))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text if isinstance(text, bytes) else text.encode("utf-8"))
    return root


def rules(found):
    return sorted({(f["file"], f["rule"]) for f in found})


def test_a_clean_item_passes(tmp_path):
    root = folder_of(tmp_path, {"item.json": "{}", "files/tool.py": "print('made up')\n", "files/test_tool.py": "assert True\n", "files/notes.md": "# Made up\n"})
    assert shared_clean.check(str(root), "program") == []
    assert shared_clean.refusal([]) == ""


@pytest.mark.parametrize("text, rule", [
    ("KEY = '" + MADE_UP_SECRET + "'\n", "secret"),
    ("-----BEGIN RSA PRIVATE KEY-----\nmadeup\n-----END RSA PRIVATE KEY-----\n", "secret"),
    ("OUT = '/Users/someone/made-up/out.txt'\n", "home-path"),
    ("OUT = '/home/someone/out.txt'\n", "home-path"),
    ("OUT = r'C:\\Users\\someone\\out.txt'\n", "home-path"),
    ("open('~/made-up/out.txt')\n", "home-path"),
    ("TO = 'someone@made-up-company.io'\n", "email"),
])
def test_a_secret_a_home_path_and_an_email_are_each_refused_and_never_quoted(tmp_path, text, rule):
    root = folder_of(tmp_path, {"files/tool.py": "import os\n" + text})
    found = shared_clean.check(str(root), "program")
    assert rules(found) == [("files/tool.py", rule)], found
    assert found[0]["line"] in (2, None) and set(found[0]) == {"file", "line", "rule", "words"}
    said = shared_clean.refusal(found)
    assert said.startswith("files/tool.py") and "someone" not in said and MADE_UP_SECRET not in said and "madeup" not in said, "the finding names the place, not the thing"


def test_what_is_not_a_finding(tmp_path):
    ok = ("TO = 'someone@example.com'\nALSO = 'a@b.example'\nPATH = '/api/users/list'\nHOME = '/usr/local/bin'\nX = 'a~/b'\nprice = 5@2\n"
          "password = hash(password)\n")
    assert shared_clean.check(str(folder_of(tmp_path, {"files/tool.py": ok})), "program") == []


def test_a_known_name_is_refused_only_when_it_is_given_and_as_a_whole_word(tmp_path):
    root = folder_of(tmp_path, {"files/notes.md": "Written for Madeup Person.\nThe madeupperson module is fine.\n"})
    assert shared_clean.check(str(root), "program") == []
    found = shared_clean.check(str(root), "program", names=["Madeup Person", "xy", ""])
    assert [(f["rule"], f["line"]) for f in found] == [("name", 1)]


def test_an_app_secret_value_is_refused_through_the_redactor(tmp_path):
    root = folder_of(tmp_path, {"files/tool.py": "a = 1\nb = 'made-up-app-value-9'\n"})
    found = shared_clean.check(str(root), "program", redact=lambda t: t.replace("made-up-app-value-9", "[redacted]"))
    assert [(f["rule"], f["line"]) for f in found] == [("secret", 2)]


def test_run_data_secret_files_other_kinds_links_and_size_are_refused(tmp_path):
    outside = tmp_path / "outside.py"
    outside.write_text("print('not the item')\n", encoding="utf-8")
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / "deep.py").write_text("print('made up')\n", encoding="utf-8")
    root = folder_of(tmp_path, {
        "files/tool.py": "print('made up')\n", "files/run.log": "made-up log\n", "files/chat.jsonl": "{}\n", "files/receipts.jsonl": "{}\n",
        "files/run_output/rr-1.json": "{}", "files/.env": "A=1\n", "files/made-up-token.txt": "x\n", "files/data.csv": "a,b\n", "files/pic.png": b"\x89PNG\x00",
        "files/big.py": "#" * (shared_clean.MAX_FILE_BYTES + 1), "files/bad.py": b"\xff\xfe\x00", "tool.py": "print('beside files/')\n",
        "files/go.sh": "echo made-up\n"})
    os.chmod(root / "files" / "go.sh", 0o755)
    (root / "files" / "link.py").symlink_to(outside)
    (root / "files" / "linked").symlink_to(elsewhere, target_is_directory=True)
    got = dict(rules(shared_clean.check(str(root), "program")))
    assert got == {"files/run.log": "run-data", "files/chat.jsonl": "run-data", "files/receipts.jsonl": "run-data", "files/run_output/rr-1.json": "run-data",
                   "files/.env": "secret-file", "files/made-up-token.txt": "secret-file", "files/data.csv": "kind", "files/pic.png": "kind",
                   "files/big.py": "file-size", "files/bad.py": "not-text", "tool.py": "kind", "files/go.sh": "executable",
                   "files/link.py": "link", "files/linked": "link"}


def test_a_template_item_holds_its_one_file_and_too_many_files_or_bytes_are_refused(tmp_path):
    root = folder_of(tmp_path, {"item.json": "{}", "spec.json": "{}", "notes.md": "extra\n"})
    assert rules(shared_clean.check(str(root), "template")) == [("notes.md", "kind")]
    assert rules(shared_clean.check(str(root), "run-template")) == [("notes.md", "kind"), ("spec.json", "kind")]
    assert rules(shared_clean.check(str(root), "made-up-kind")) == [("", "kind")] and rules(shared_clean.check(str(tmp_path / "none"), "program")) == [("", "kind")]
    many = tmp_path / "many"
    (many / "files").mkdir(parents=True)
    for n in range(shared_clean.MAX_FILES + 1):
        (many / "files" / f"m{n:03d}.py").write_text("x = 1\n", encoding="utf-8")
    assert ("", "too-many") in rules(shared_clean.check(str(many), "program"))
    heavy = tmp_path / "heavy"
    (heavy / "files").mkdir(parents=True)
    for n in range(shared_clean.MAX_ITEM_BYTES // shared_clean.MAX_FILE_BYTES + 1):
        (heavy / "files" / f"h{n}.py").write_text("#" * shared_clean.MAX_FILE_BYTES, encoding="utf-8")
    assert rules(shared_clean.check(str(heavy), "program")) == [("", "item-size")]


# ---- the copy ------------------------------------------------------------------------------------------------------------------
def test_an_address_is_https_ssh_or_a_folder_and_never_holds_a_password():
    for good in ("https://github.com/made-up/library", "git@github.com:made-up/library.git", "ssh://git@github.com/made-up/library", "/made/up/folder"):
        assert shared_repo.address_problem(good) == "" and shared_repo.shown(good) == good
    for bad in ("", "   ", "https://someone:made-up-password@github.com/made-up/library", "--upload-pack=made-up", "http://made-up.example/x",
                "ext::sh -c made-up", "a\nb", "x" * 600):
        assert shared_repo.address_problem(bad) != "" and shared_repo.shown(bad) == "", bad
    assert "password" in shared_repo.address_problem("https://someone:made-up-password@github.com/x")


def test_an_https_address_with_a_token_and_no_password_is_refused_and_never_shown():
    """A token alone in an https address (https://<token>@host/...) is a secret too: refused, and shown as nothing."""
    for bad in ("https://ghp_madeUpToken0123456789@github.com/made-up/library", "https://made-up-user@github.com/made-up/library",
                "HTTPS://ghp_madeUpToken0123456789@github.com/made-up/library"):
        problem = shared_repo.address_problem(bad)
        assert "token" in problem and "ghp_" not in problem and shared_repo.shown(bad) == "", bad
    assert shared_repo.address_problem("ssh://git@github.com/made-up/library") == ""      # an ssh login name is no secret


def test_the_copy_is_cloned_then_moved_forward_and_a_failed_pull_keeps_the_last_copy(tmp_path):
    shared, dest = Shared(tmp_path), tmp_path / "copy"
    first = shared.push()
    assert shared_repo.sync(shared.address, str(dest)) == {"ok": True, "changed": True, "commit": first, "error": ""}
    assert shared_repo.sync(shared.address, str(dest)) == {"ok": True, "changed": False, "commit": first, "error": ""}
    (shared.work / "more.txt").write_text("made up\n", encoding="utf-8")
    second = shared.push()
    assert shared_repo.sync(shared.address, str(dest)) == {"ok": True, "changed": True, "commit": second, "error": ""}
    assert (dest / "more.txt").read_text(encoding="utf-8") == "made up\n"
    shutil.move(str(shared.bare), str(tmp_path / "gone.git"))                       # the shared repository cannot be reached
    got = shared_repo.sync(shared.address, str(dest))
    assert got["ok"] is False and got["commit"] == second and got["error"] and shared.address not in got["error"]
    assert (dest / "more.txt").exists() and shared_repo.head(str(dest)) == second, "the last copy stays"
    got = shared_repo.sync(str(tmp_path / "no-such.git"), str(tmp_path / "other"))
    assert got == {"ok": False, "changed": False, "commit": None, "error": "There is no shared library at that address."}
    assert not (tmp_path / "other").exists() and [p.name for p in tmp_path.iterdir() if p.name.startswith(".")] == []


def test_a_rewritten_history_is_refused_and_another_address_is_cloned_afresh(tmp_path):
    shared, dest = Shared(tmp_path), tmp_path / "copy"
    (shared.work / "a.txt").write_text("one\n", encoding="utf-8")
    first = shared.push()
    assert shared_repo.sync(shared.address, str(dest))["ok"]
    run_git(shared.work, "commit", "--quiet", "--amend", "-m", "rewritten")
    run_git(shared.work, "push", "--quiet", "--force", "origin", "HEAD:main")
    got = shared_repo.sync(shared.address, str(dest))
    assert got["ok"] is False and got["commit"] == first and "rewritten" in got["error"]
    second_root = tmp_path / "second"
    second_root.mkdir()
    other = Shared(second_root)
    (other.work / "b.txt").write_text("two\n", encoding="utf-8")
    there = other.push()
    assert shared_repo.sync(other.address, str(dest)) == {"ok": True, "changed": True, "commit": there, "error": ""}
    assert (dest / "b.txt").exists() and not (dest / "a.txt").exists()


def test_git_missing_or_slow_is_an_answer_not_an_error(tmp_path, monkeypatch):
    monkeypatch.setattr(shared_repo.shutil, "which", lambda name: None)
    got = shared_repo.sync("https://github.com/made-up/library", str(tmp_path / "copy"))
    assert got == {"ok": False, "changed": False, "commit": None, "error": "Git is not installed on this computer."}
    monkeypatch.undo()

    def slow(*a, **k):
        raise subprocess.TimeoutExpired("git", 1)
    monkeypatch.setattr(shared_repo.subprocess, "run", slow)
    got = shared_repo.sync("https://github.com/made-up/library", str(tmp_path / "copy"))
    assert got["ok"] is False and got["error"] == "The shared library did not answer in time."


def test_a_link_in_the_shared_repository_is_checked_out_as_text_and_no_hook_runs(tmp_path):
    shared, dest = Shared(tmp_path), tmp_path / "copy"
    os.symlink("/etc/hosts", shared.work / "link.txt")
    shared.push()
    assert shared_repo.sync(shared.address, str(dest))["ok"]
    assert not os.path.islink(dest / "link.txt") and (dest / "link.txt").read_text(encoding="utf-8") == "/etc/hosts"


# ---- the Shared layer ----------------------------------------------------------------------------------------------------------
def test_no_address_nothing_happens(world, monkeypatch):
    L, shared, data, library = world
    (data / shared_library.SETTINGS_FILE).unlink()
    called = []
    got = shared_library.sync(str(data), str(library), pull=lambda *a: called.append(a))
    assert called == [] and got["connected"] is False and got["items"] == [] and got["last_synced"] is None and got["error"] == ""
    assert not (data / "library-shared").exists() and shared_library.sync_soon(str(data), str(library)) is None
    monkeypatch.setenv(shared_library.ENV_NAME, "  /made/up/place  ")
    assert shared_library.address(str(data)) == "/made/up/place", "the environment wins"


def test_a_shared_template_is_taken_into_the_library_and_j2_finds_it_like_a_local_one(world):
    L, shared, data, library = world
    t = a_template(L)
    share_template(L, shared, t)
    commit = shared.push()
    got = sync(world)
    assert got["connected"] is True and got["error"] == "" and got["commit"] == commit and got["repo"] == shared.address and got["last_ok"] == got["last_synced"]
    row = by_key(got)["template/website/section/made-up-cafe-menu@1"]
    assert (row["state"], row["author"], row["name"], row["why"]) == ("taken", AUTHOR, "Made-up cafe menu", "")
    assert row["local"] == {"artifact": "website", "section_slug": "section", "slug": "made-up-cafe-menu", "version": 1}
    assert got["counts"] == {"taken": 1, "shared": 0, "refused": 0}
    # J2's own index and J2's own lookup: the template is a library template like any other
    entry = next(e for e in L.index()["templates"] if e["slug"] == "made-up-cafe-menu")
    assert [v["sha"] for v in entry["versions"]] == [t.compute_sha()]
    assert L.get("Made-up cafe menu@1", "website", "Section").compute_sha() == t.compute_sha()
    # D795: no router reads candidates any more; the library's own index and lookup above are what a shared template must reach
    assert shared_library.origins(str(data)) == {"website/section/made-up-cafe-menu@1": {"author": AUTHOR, "version": 1, "kind": "template"}}
    # a second sync changes nothing and writes no second version
    again = sync(world)
    assert by_key(again)["template/website/section/made-up-cafe-menu@1"]["state"] == "taken" and len(L.index()["templates"]) == 1
    assert len(next(e for e in L.index()["templates"] if e["slug"] == "made-up-cafe-menu")["versions"]) == 1


def test_a_local_item_is_never_replaced_and_the_shared_number_can_differ_from_the_local_one(world):
    L, shared, data, library = world
    mine, _, _ = L.store(a_template(L, fact="made-up flat white"))                  # this computer's own "Made-up cafe menu", version 1
    theirs = a_template(L, fact="made-up espresso")
    share_template(L, shared, theirs)
    shared.push()
    row = by_key(sync(world))["template/website/section/made-up-cafe-menu@1"]
    assert row["state"] == "taken" and row["local"]["version"] == 2, "the shared one is the family's next version here"
    assert L.get("Made-up cafe menu@1", "website", "Section").compute_sha() == mine.compute_sha(), "the local one is as it was"
    assert L.get("Made-up cafe menu@2", "website", "Section").compute_sha() == theirs.compute_sha()
    assert shared_library.origins(str(data)) == {"website/section/made-up-cafe-menu@2": {"author": AUTHOR, "version": 1, "kind": "template"}}


def test_a_run_template_is_taken_with_its_section_template_named_by_its_number_here(world):
    L, shared, data, library = world
    L.store(a_template(L, fact="made-up flat white"))                               # so the shared template becomes version 2 here
    share_template(L, shared, a_template(L))
    shared.item("run-template", ["made-up-cafe-site"], 1, {"template.json": a_run_template(L)})
    shared.push()
    got = by_key(sync(world))
    assert got["run-template/made-up-cafe-site@1"]["state"] == "taken" and got["run-template/made-up-cafe-site@1"]["local"] == {"id": "made-up-cafe-site"}
    rt = L.get_run_template("made-up-cafe-site")
    assert rt.workflows[0].section_template == "Made-up cafe menu@2" and [r["id"] for r in L.run_template_list()] == ["made-up-cafe-site"]
    assert shared_library.origins(str(data))["run-template/made-up-cafe-site"] == {"author": AUTHOR, "version": 1, "kind": "run-template"}
    assert by_key(sync(world))["run-template/made-up-cafe-site@1"]["state"] == "taken"


def test_a_local_run_template_of_the_same_name_is_kept(world):
    L, shared, data, library = world
    L.save_run_template(L.RunTemplate.model_validate({**a_run_template(L), "description": "this computer's own"}))
    shared.item("run-template", ["made-up-cafe-site"], 1, {"template.json": a_run_template(L)})
    shared.push()
    row = by_key(sync(world))["run-template/made-up-cafe-site@1"]
    assert row["state"] == "refused" and "local one is kept" in row["why"]
    assert L.get_run_template("made-up-cafe-site").description == "this computer's own" and shared_library.origins(str(data)) == {}


def test_a_program_artifact_stays_in_the_shared_layer(world):
    L, shared, data, library = world
    shared.item("program", ["made-up-digest"], 1, {"files/tool.py": "print('made up')\n", "files/test_tool.py": "assert True\n"}, name="Made-up digest")
    shared.push()
    got = sync(world)
    row = by_key(got)["program/made-up-digest@1"]
    assert (row["state"], row["local"], row["name"]) == ("shared", None, "Made-up digest") and got["counts"] == {"taken": 0, "shared": 1, "refused": 0}
    assert not (library / "artifacts").exists() and L.index()["templates"] == [], "nothing of it is in the library: it is listed, to view and to copy"
    assert (data / "library-shared" / "repo" / "programs" / "made-up-digest" / "v1" / "files" / "tool.py").exists()


def test_a_dirty_item_is_skipped_and_named_and_the_others_are_taken(world):
    L, shared, data, library = world
    share_template(L, shared, a_template(L))
    shared.item("program", ["with-a-secret"], 1, {"files/tool.py": "KEY = '" + MADE_UP_SECRET + "'\n"})
    shared.item("program", ["with-a-home-path"], 1, {"files/tool.py": "OUT = '/Users/someone/out.txt'\n"})
    shared.item("program", ["with-an-email"], 1, {"files/tool.py": "TO = 'someone@made-up-company.io'\n"})
    shared.item("program", ["with-a-log"], 1, {"files/tool.py": "x = 1\n", "files/run.log": "made-up\n"})
    got = shared.push() and sync(world)
    rows = by_key(got)
    assert got["counts"] == {"taken": 1, "shared": 0, "refused": 4} and got["error"] == ""
    for name, words in (("with-a-secret", "the shape of a secret"), ("with-a-home-path", "home folder"), ("with-an-email", "an email address"),
                        ("with-a-log", "a run's own record")):
        row = rows[f"program/{name}@1"]
        assert row["state"] == "refused" and row["why"].startswith("The cleaning check refused it: files/") and words in row["why"], row
    text = (data / "library-shared" / "state.json").read_text(encoding="utf-8") + json.dumps(got)
    assert MADE_UP_SECRET not in text and "someone" not in text, "what was found is never written down or sent to the page"


def test_a_file_that_differs_from_its_record_or_is_not_listed_is_refused(world):
    L, shared, data, library = world
    wrong = shared.item("program", ["wrong-sha"], 1, {"files/tool.py": "x = 1\n"})
    (wrong / "files" / "tool.py").write_text("x = 2\n", encoding="utf-8")
    extra = shared.item("program", ["an-extra-file"], 1, {"files/tool.py": "x = 1\n"})
    (extra / "files" / "more.py").write_text("y = 1\n", encoding="utf-8")
    shared.item("program", ["no-record"], 1, {"files/tool.py": "x = 1\n"}, record=False)
    shared.item("program", ["no-author"], 1, {"files/tool.py": "x = 1\n"}, author="not a login!")
    moved = shared.item("program", ["moved"], 1, {"files/tool.py": "x = 1\n"})
    shutil.move(str(moved), str(moved.parent / "v2"))
    template = a_template(L)
    shared.item("template", ["website", "section", "another-name"], 1, {"spec.json": template.model_dump(exclude={"used_by"})})
    shared.item("template", ["website", "section", "not-a-template"], 1, {"spec.json": {"name": "made up"}})
    shared.push()
    rows = by_key(sync(world))
    why = {k.split("/", 1)[1]: r["why"] for k, r in rows.items()}
    assert all(r["state"] == "refused" for r in rows.values()) and len(rows) == 7
    assert "sha256 differs" in why["wrong-sha@1"] and "not the ones its record lists" in why["an-extra-file@1"] and "no item record" in why["no-record@1"]
    assert "who made it" in why["no-author@1"] and "does not match the folder" in why["moved@2"]
    assert "not the one its folder names" in why["website/section/another-name@1"] and "own check refused it" in why["website/section/not-a-template@1"]
    assert L.index()["templates"] == []


def test_a_version_that_changes_after_it_was_shared_is_refused_and_the_copy_taken_before_is_kept(world):
    L, shared, data, library = world
    first = a_template(L)
    share_template(L, shared, first)
    shared.push()
    assert by_key(sync(world))["template/website/section/made-up-cafe-menu@1"]["state"] == "taken"
    changed = a_template(L, fact="made-up cold brew")                              # the same name and number, other content
    share_template(L, shared, changed)
    shared.push()
    row = by_key(sync(world))["template/website/section/made-up-cafe-menu@1"]
    assert row["state"] == "refused" and "Versions never change" in row["why"] and row["local"]["version"] == 1
    entry = next(e for e in L.index()["templates"] if e["slug"] == "made-up-cafe-menu")
    assert [v["sha"] for v in entry["versions"]] == [first.compute_sha()], "nothing new was written"
    # the change as a new version is taken
    share_template(L, shared, first)
    share_template(L, shared, a_template(L, fact="made-up cold brew", version=2))
    shared.push()
    rows = by_key(sync(world))
    assert rows["template/website/section/made-up-cafe-menu@1"]["state"] == "taken" and rows["template/website/section/made-up-cafe-menu@2"]["state"] == "taken"
    assert len(next(e for e in L.index()["templates"] if e["slug"] == "made-up-cafe-menu")["versions"]) == 2


def test_offline_the_last_copy_and_everything_taken_stay(world):
    L, shared, data, library = world
    share_template(L, shared, a_template(L))
    shared.push()
    before = sync(world)
    shutil.move(str(shared.bare), str(shared.bare.parent / "unreachable.git"))
    after = sync(world)
    assert after["connected"] is True and after["error"] and after["last_ok"] == before["last_ok"] and after["commit"] == before["commit"]
    assert after["items"] == before["items"] and after["counts"] == {"taken": 1, "shared": 0, "refused": 0}
    assert L.get("Made-up cafe menu@1", "website", "Section") is not None
    assert shared_library.status(str(data)) == after


def test_a_repository_that_is_not_a_shared_library_gives_nothing_and_a_pull_that_raises_is_an_answer(world):
    L, shared, data, library = world
    (shared.work / "library.json").write_text(json.dumps({"schema": "something-else/1"}), encoding="utf-8")
    share_template(L, shared, a_template(L))
    shared.push()
    got = sync(world)
    assert got["items"] == [] and got["error"] == "" and L.index()["templates"] == []

    def boom(address, dest):
        raise RuntimeError("made-up failure")
    got = shared_library.sync(str(data), str(library), pull=boom)
    assert got["error"] == "The shared library could not be pulled." and "made-up" not in json.dumps(got)


def test_an_address_with_a_password_is_never_shown_or_pulled(world):
    L, shared, data, library = world
    (data / shared_library.SETTINGS_FILE).write_text(json.dumps({"repo": "https://someone:made-up-password@github.com/made-up/library"}), encoding="utf-8")
    got = sync(world)
    assert got["connected"] is False and got["repo"] == "" and "password" in got["error"] and "made-up-password" not in json.dumps(got)
    assert not (data / "library-shared" / "repo").exists()
    assert "made-up-password" not in (data / "library-shared" / "state.json").read_text(encoding="utf-8")


# ---- the mark on a row that came from the shared repository --------------------------------------------------------------------
def test_the_template_shelf_marks_what_came_from_the_shared_repository_and_who_made_it(world):
    L, shared, data, library = world
    L.store(a_template(L, name="Made-up local menu", fact="made-up flat white"))      # this computer's own
    share_template(L, shared, a_template(L))
    shared.item("run-template", ["made-up-cafe-site"], 1, {"template.json": a_run_template(L)})
    shared.push()
    sync(world)
    L.save_run_template(L.RunTemplate.model_validate({**a_run_template(L, tid="made-up-local-site"), "made_from_run": "j2-20260102-000000-0000"}))
    shelf = L.shelf_templates(root=str(data / "no-runs"))
    marked = shared_library.mark_shelf(shelf, str(data))
    rows = {v["key"]: v for t in marked["types"] for s in t["sections"] for v in s["variants"]}
    assert rows["website/section/made-up-cafe-menu/v1"]["shared"] == {"author": AUTHOR, "version": 1}
    assert "shared" not in rows["website/section/made-up-local-menu/v1"], "a row of this computer's own is as it was"
    rts = {r["id"]: r for r in marked["run_templates"]}
    assert rts["made-up-cafe-site"]["shared"] == {"author": AUTHOR, "version": 1} and "shared" not in rts["made-up-local-site"]
    assert all("shared" not in v for t in shelf["types"] for s in t["sections"] for v in s["variants"]), "the shelf J2 gave is not changed"
    assert all("shared" not in s["generic"] for t in marked["types"] for s in t["sections"])
    assert {k: v for k, v in marked.items() if k not in ("types", "run_templates")} == {k: v for k, v in shelf.items() if k not in ("types", "run_templates")}


def test_a_shelf_with_nothing_shared_or_one_that_cannot_be_read_comes_back_as_it_is(world, tmp_path):
    L, shared, data, library = world
    shelf = L.shelf_templates(root=str(data / "no-runs"))
    assert shared_library.mark_shelf(shelf, str(data)) is shelf, "nothing was taken: nothing to mark"
    for odd in (None, [], "x", {"types": "x"}, {"types": [{"sections": [{"variants": [{"key": 7}]}]}]}):
        assert shared_library.mark_shelf(odd, str(data)) == odd
    assert shared_library.mark_shelf(shelf, str(tmp_path / "no-such-data")) is shelf


def test_the_catalog_view_marks_its_shelf_from_the_data_folder_beside_the_library(world, monkeypatch):
    L, shared, data, library = world
    from types import SimpleNamespace

    from sutra_app.engine import views
    asked = []
    monkeypatch.setattr(views.j2_template_lib, "catalog_view", lambda: {"schema": "catalog/1", "shelf": {"types": [], "run_templates": []}, "artifacts": [], "runs": []})
    monkeypatch.setattr(shared_library, "mark_shelf", lambda shelf, where: asked.append(where) or {**shelf, "marked": True})
    monkeypatch.setattr(views, "library_artifacts", lambda lib: [])
    reply = views.catalog(SimpleNamespace(library=str(library), runs_dir=""), {})
    assert json.loads(reply.body)["shelf"]["marked"] is True and asked == [str(data)]
