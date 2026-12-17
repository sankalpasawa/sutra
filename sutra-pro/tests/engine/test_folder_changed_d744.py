"""D744 (R-95): run orchard-drift (j2-20261217-083143-1551) saved its game to the project folder; the owner then asked the model in chat to
add a fruit time limit, and the model changed game.js, index.html and style.css there. "Open the site" and the Result tab still showed the
run's own version, with no word that the folder's copy differs. The state now names the files changed in the folder since the run saved them."""
import json
from pathlib import Path

from sutra_app.engine.host import export

from test_export_to_folder import ROWS, folder, run, write  # noqa: F401  (fixtures)


def record(run_dir: Path, folder_: Path) -> None:
    (run_dir / export.RECORD).write_text(json.dumps({"folder": str(folder_)}), encoding="utf-8")


def test_a_file_changed_in_the_folder_since_the_run_saved_it_is_named(run, folder):  # noqa: F811
    export.export_run(run, folder, "j2-1", ROWS)
    record(run, folder)
    assert export.folder_changed(run, "j2-1") is None      # nothing changed yet
    write(folder / "prd.md", "# PRD v1, edited in chat\n")
    assert export.folder_changed(run, "j2-1") == {"folder": str(folder), "files": ["prd.md"]}


def test_nothing_is_named_for_an_older_run_or_a_run_that_saved_nothing(run, folder):  # noqa: F811
    export.export_run(run, folder, "j2-1", ROWS)
    record(run, folder)
    write(folder / "prd.md", "changed")
    assert export.folder_changed(run, "j2-0") is None      # a later run saved there: its own page says it
    (run / export.RECORD).unlink()
    assert export.folder_changed(run, "j2-1") is None
