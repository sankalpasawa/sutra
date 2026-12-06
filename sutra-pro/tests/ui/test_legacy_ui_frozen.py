"""The server-rendered UI is frozen legacy: no new file of any kind may be added under `sutra_app/ui`.

Sutra Pro's interface is React + TypeScript in `webui/`, with Three.js for the graph/spatial views (sutra-pro/AGENTS.md,
"The UI is React + Three.js: never native HTML"). The old UI is the hand-written pages under `sutra_app/ui/pages` and the scripts,
styles, images, fonts and vendored libraries under `sutra_app/ui/static`. It stays only until the React app has replaced it; it gets no
features and nothing new.

`legacy_ui_files.txt` lists EVERY file of that old UI (any extension: .js .mjs .html .css, and the images, fonts, licences and notes that
sit with them). The only other files allowed under `sutra_app/ui` are the React host's own Python, named in HOST below. This test fails when
  * ANY other file is ADDED under `sutra_app/ui`, whatever its extension (.py .svg .json .woff2 .webp ...) and in whatever folder, a new
    folder included (the new thing belongs in `webui/` as a React component), and
  * a listed file no longer exists (delete its line: the list can only shrink, so removing the old UI never needs a second edit).
Editing an existing file is not blocked here; the rule is that it gets no features.
"""

from pathlib import Path

HERE = Path(__file__).resolve().parent
UI = HERE.parents[1] / "sutra_app" / "ui"
FROZEN = HERE / "legacy_ui_files.txt"

# The React host: the Python that serves and boots the React app. It must live in this package; it is not UI and gets no HTML.
HOST = frozenset({"__init__.py", "boot.py", "routes.py", "webui.py"})
# Never part of the source: bytecode caches and the macOS folder file.
_IGNORED_PARTS = {"__pycache__"}
_IGNORED_NAMES = {".DS_Store"}


def _walk(root: Path) -> tuple[set[str], set[str]]:
    """Every file and every folder under `root`, as posix paths relative to it."""
    files, folders = set(), set()
    for path in root.rglob("*"):
        if _IGNORED_PARTS & set(path.parts) or path.name in _IGNORED_NAMES:
            continue
        rel = path.relative_to(root).as_posix()
        if path.is_dir():
            folders.add(rel)
        elif path.is_file():
            files.add(rel)
    return files, folders


def _parents(rel: str) -> set[str]:
    return {p.as_posix() for p in Path(rel).parents if p.as_posix() != "."}


def new_things(root: Path, frozen: set[str], host: frozenset[str] = HOST) -> list[str]:
    """What sits under `root` that is neither a frozen legacy file, a host file, nor a folder that holds one of those."""
    allowed_files = frozen | set(host)
    allowed_folders = set().union(*(_parents(f) for f in allowed_files)) if allowed_files else set()
    files, folders = _walk(root)
    return sorted([f for f in files if f not in allowed_files] + [d + "/" for d in folders if d not in allowed_folders])


def _frozen() -> set[str]:
    return {line.strip() for line in FROZEN.read_text(encoding="utf-8").splitlines() if line.strip()}


def test_the_legacy_ui_file_list_is_not_empty_and_the_folders_are_where_we_look():
    # a gate that looks in the wrong place and finds nothing would pass forever
    assert (UI / "pages").is_dir() and (UI / "static").is_dir()
    assert len(_frozen()) > 90
    assert HOST <= _walk(UI)[0], "a HOST file is missing: update HOST in this test"
    present, _ = _walk(UI)
    assert {"pages/home.html", "static/vendor/fonts/figtree.woff2", "static/img/avatars/asha.webp"} <= present


def test_no_new_file_of_any_kind_is_added_under_sutra_app_ui():
    added = new_things(UI, _frozen())
    assert not added, (
        "New file(s) or folder(s) under sutra_app/ui: " + ", ".join(added) + ". Sutra Pro's UI is React + TypeScript in webui/ "
        "(Three.js for graph views); nothing is added under sutra_app/ui, whatever its extension. Build it as a React component there."
    )


def test_every_listed_legacy_file_still_exists():
    gone = sorted(_frozen() - _walk(UI)[0])
    assert not gone, "These legacy UI files are gone; delete their lines from tests/ui/legacy_ui_files.txt: " + ", ".join(gone)


def test_a_host_file_is_not_also_a_legacy_file():
    # the two lists mean different things: a legacy line can be deleted with the old UI, a host file cannot
    assert not (_frozen() & HOST)


# ---- the gate itself, against a temp tree (so it cannot go blind: each seeded newcomer must be caught) -------------------------------

def _tree(tmp_path: Path, *rels: str) -> Path:
    for rel in rels:
        target = tmp_path / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"x")
    return tmp_path


_BASE = ("pages/home.html", "static/js/a.js", "static/css/a.css", "boot.py", "webui.py")
_FROZEN = {"pages/home.html", "static/js/a.js", "static/css/a.css"}
_TEST_HOST = frozenset({"boot.py", "webui.py"})


def test_the_gate_lets_the_known_tree_through(tmp_path):
    root = _tree(tmp_path, *_BASE)
    (root / "static" / "__pycache__").mkdir()
    (root / "static" / "__pycache__" / "x.pyc").write_bytes(b"x")
    (root / ".DS_Store").write_bytes(b"x")
    assert new_things(root, _FROZEN, _TEST_HOST) == []


def test_the_gate_catches_a_new_file_of_every_kind(tmp_path):
    for name in ("new.py", "icon.svg", "data.json", "font.woff2", "pic.webp", "page.html", "x.js", "x.css", "NOTES.md", "noext"):
        root = _tree(tmp_path / name.replace(".", "_"), *_BASE, f"static/{name}")
        assert new_things(root, _FROZEN, _TEST_HOST) == [f"static/{name}"], name


def test_the_gate_catches_a_new_file_beside_the_host_files_and_in_a_new_folder(tmp_path):
    assert new_things(_tree(tmp_path / "a", *_BASE, "extra.py"), _FROZEN, _TEST_HOST) == ["extra.py"]
    root = _tree(tmp_path / "b", *_BASE, "components/Button.py")
    assert new_things(root, _FROZEN, _TEST_HOST) == ["components/", "components/Button.py"]
    root = _tree(tmp_path / "c", *_BASE)
    (root / "static" / "empty").mkdir()
    assert new_things(root, _FROZEN, _TEST_HOST) == ["static/empty/"]


def test_the_gate_catches_a_file_that_is_neither_listed_nor_a_host_file_even_when_named_like_one(tmp_path):
    root = _tree(tmp_path, *_BASE, "static/js/boot.py")
    assert new_things(root, _FROZEN, _TEST_HOST) == ["static/js/boot.py"]
