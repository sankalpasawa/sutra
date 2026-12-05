"""The server-rendered UI is frozen legacy: no new native-HTML UI file may be added.

Sutra Pro's interface is React + TypeScript in `webui/`, with Three.js for the graph/spatial views (sutra-pro/AGENTS.md,
"The UI is React + Three.js: never native HTML"). The old UI is the hand-written pages under `sutra_app/ui/pages` and the scripts,
styles and vendored libraries under `sutra_app/ui/static`. It stays only until the React app has replaced it; it gets no features and
nothing new.

`legacy_ui_files.txt` lists every .js / .mjs / .html / .css file of that old UI. This test fails when
  * a file is ADDED to it (the new thing belongs in `webui/` as a React component), and
  * a listed file no longer exists (delete its line: the list can only shrink, so removing the old UI never needs a second edit).
Editing an existing file is not blocked here; the rule is that it gets no features.
"""

from pathlib import Path

HERE = Path(__file__).resolve().parent
UI = HERE.parents[1] / "sutra_app" / "ui"
FROZEN = HERE / "legacy_ui_files.txt"
SUFFIXES = {".js", ".mjs", ".html", ".css"}
FOLDERS = ("pages", "static")


def _present() -> set[str]:
    found = set()
    for folder in FOLDERS:
        for path in (UI / folder).rglob("*"):
            if path.is_file() and path.suffix in SUFFIXES and "__pycache__" not in path.parts:
                found.add(path.relative_to(UI).as_posix())
    return found


def _frozen() -> set[str]:
    return {line.strip() for line in FROZEN.read_text(encoding="utf-8").splitlines() if line.strip()}


def test_the_legacy_ui_file_list_is_not_empty_and_the_folders_are_where_we_look():
    # a gate that looks in the wrong place and finds nothing would pass forever
    assert (UI / "pages").is_dir() and (UI / "static").is_dir()
    assert len(_frozen()) > 50


def test_no_new_native_html_ui_file_is_added():
    added = sorted(_present() - _frozen())
    assert not added, (
        "New server-rendered UI file(s): " + ", ".join(added) + ". Sutra Pro's UI is React + TypeScript in webui/ "
        "(Three.js for graph views); do not add HTML/JS/CSS under sutra_app/ui. Build it as a React component there."
    )


def test_every_listed_legacy_file_still_exists():
    gone = sorted(_frozen() - _present())
    assert not gone, "These legacy UI files are gone; delete their lines from tests/ui/legacy_ui_files.txt: " + ", ".join(gone)
