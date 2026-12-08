"""scripts/stage_webui.py (D566): the built React app is copied into the package so the wheel carries it.

The staged folder is the one pyproject.toml lists as package data, MANIFEST.in puts in the sdist and .gitignore leaves out of git; the copy leaves out source
maps and hidden files, replaces the folder whole, and refuses an app the server could not serve. These tests use a stand-in app and never run npm.
"""
import importlib.util
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "stage_webui.py"
_spec = importlib.util.spec_from_file_location("stage_webui", SCRIPT)
sw = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sw)

INDEX = '<!doctype html><html><head><!--SUTRA-BOOT--></head><body><div id="root"></div><script type="module" src="./assets/index-abc.js"></script></body></html>\n'


def make_app(root: Path, **extra: str) -> Path:
    """A built app as vite leaves it: index.html, hashed assets, source maps, a font."""
    files = {"index.html": INDEX, "assets/index-abc.js": "export const x = 1\n", "assets/index-abc.js.map": '{"version":3}\n', "assets/index-abc.css": ":root{}\n",
             "assets/fonts/figtree.woff2": "font", **extra}
    for name, text in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return root


def tree_of(folder: Path) -> list[str]:
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())


# mutation: change `p.suffix != ".map"` to `True` in stage() -> this test goes red
def test_staging_copies_the_app_without_its_source_maps(tmp_path):
    dist = make_app(tmp_path / "dist")
    dest = tmp_path / "package" / "webui_dist"
    staged = sw.stage(dist, dest)
    assert tree_of(dest) == ["assets/fonts/figtree.woff2", "assets/index-abc.css", "assets/index-abc.js", "index.html"] == staged
    assert (dest / "assets" / "index-abc.js").read_text() == "export const x = 1\n" and (dest / "index.html").read_text() == INDEX


# mutation: delete the `rmtree(dest)` in stage() -> this test goes red
def test_staging_replaces_the_folder_whole_so_no_file_of_an_older_build_survives(tmp_path):
    dest = tmp_path / "webui_dist"
    sw.stage(make_app(tmp_path / "old", **{"assets/index-old999.js": "old"}), dest)
    assert "assets/index-old999.js" in tree_of(dest)
    sw.stage(make_app(tmp_path / "new"), dest)
    assert "assets/index-old999.js" not in tree_of(dest)


def test_hidden_files_are_not_staged(tmp_path):
    dist = make_app(tmp_path / "dist", **{".DS_Store": "x", "assets/.hidden.js": "x"})
    sw.stage(dist, tmp_path / "out")
    assert not [name for name in tree_of(tmp_path / "out") if "/." in "/" + name]


# mutation: delete the problems check at the top of stage() -> the first three cases go red
@pytest.mark.parametrize("make,expect", [
    (lambda d: d.mkdir(), "has no index.html"),
    (lambda d: make_app(d, **{"index.html": "<!doctype html>"}), "holds <!--SUTRA-BOOT--> 0 time(s), not once"),
    (lambda d: make_app(d, **{"index.html": INDEX + "<!--SUTRA-BOOT-->"}), "holds <!--SUTRA-BOOT--> 2 time(s), not once"),
    (lambda d: [make_app(d), (d / "assets" / "index-abc.js").unlink()], "holds no .js file"),
])
def test_an_app_the_server_could_not_serve_is_refused_and_the_staged_copy_is_left_alone(tmp_path, make, expect):
    dist, dest = tmp_path / "dist", tmp_path / "webui_dist"
    make(dist)
    dest.mkdir()
    (dest / "kept.txt").write_text("kept")
    with pytest.raises(SystemExit) as stop:
        sw.stage(dist, dest)
    assert expect in str(stop.value)
    assert (dest / "kept.txt").read_text() == "kept", "a refused build does not touch what was staged"


def test_the_marker_is_the_servers():
    from sutra_app.webhost.boot import BOOT_MARKER

    assert sw.BOOT_MARKER == BOOT_MARKER


def test_the_destination_is_the_folder_the_package_data_the_sdist_and_the_settings_name():
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())
    from sutra_app import config

    assert sw.DEST == ROOT / "sutra_app" / config.WEBUI_BUNDLE
    assert f"{config.WEBUI_BUNDLE}/**/*" in pyproject["tool"]["setuptools"]["package-data"]["sutra_app"]
    assert f"recursive-include sutra_app/{config.WEBUI_BUNDLE} *" in (ROOT / "MANIFEST.in").read_text().splitlines()
    assert f"/sutra_app/{config.WEBUI_BUNDLE}/" in (ROOT / ".gitignore").read_text().splitlines()
    assert sw.DIST == ROOT / "webui" / "dist"


def test_the_staged_folder_is_not_under_the_frozen_legacy_ui():
    """No new file under sutra_app/ui (AGENTS.md): the app is staged beside it."""
    assert "ui" not in sw.DEST.relative_to(ROOT).parts[:-1] and sw.DEST.parent == ROOT / "sutra_app"


def test_the_package_data_glob_reaches_a_file_at_the_top_and_one_deep_in_the_staged_folder(tmp_path):
    """setuptools reads `webui_dist/**/*` the way check_wheel.py does (glob, recursive): the index and a font three folders down both match."""
    import glob

    app = make_app(tmp_path / "dist", **{"assets/fonts/deep/er/x.woff2": "font"})
    sw.stage(app, tmp_path / "sutra_app" / "webui_dist")
    found = {Path(f).as_posix() for f in glob.glob("webui_dist/**/*", root_dir=tmp_path / "sutra_app", recursive=True) if (tmp_path / "sutra_app" / f).is_file()}
    assert {"webui_dist/index.html", "webui_dist/assets/fonts/deep/er/x.woff2", "webui_dist/assets/index-abc.js"} <= found
    assert not [f for f in found if f.endswith(".map")]


# mutation: change `--build` to `--builds` in the parser -> this test goes red
def test_the_command_line_stages_cleans_and_refuses(tmp_path, monkeypatch, capsys):
    dist = make_app(tmp_path / "dist")
    monkeypatch.setattr(sw, "DIST", dist)
    monkeypatch.setattr(sw, "DEST", tmp_path / "root" / "sutra_app" / "webui_dist")
    monkeypatch.setattr(sw, "ROOT", tmp_path / "root")
    assert sw.main([]) == 0 and "staged 4 files of webui/dist into sutra_app/webui_dist (no source maps)" in capsys.readouterr().out
    assert sw.main(["--clean"]) == 0 and not sw.DEST.exists()
    assert sw.main(["--clean"]) == 0, "cleaning what is not there is fine"
    with pytest.raises(SystemExit) as bad:
        sw.main(["--nope"])
    assert bad.value.code == 2


def test_the_script_run_as_a_program_reports_a_refusal_on_stderr_with_status_1(tmp_path):
    """Copied beside an empty webui/: it must not build or stage anything, and say why."""
    product = tmp_path / "product"
    (product / "scripts").mkdir(parents=True)
    (product / "webui").mkdir()
    (product / "scripts" / "stage_webui.py").write_text(SCRIPT.read_text())
    done = subprocess.run([sys.executable, str(product / "scripts" / "stage_webui.py")], capture_output=True, text=True, timeout=60)
    assert done.returncode == 1 and done.stdout == ""
    assert done.stderr.startswith("stage_webui.py: ") and "has no index.html" in done.stderr
    assert not (product / "sutra_app").exists()


def test_build_runs_npm_ci_then_npm_run_build_in_webui_and_stops_at_the_first_failure(tmp_path, monkeypatch):
    calls = []

    def fake_run(command, cwd=None, **kwargs):
        calls.append((command[1:], cwd))
        return subprocess.CompletedProcess(command, 0 if len(calls) < 2 else 3)

    monkeypatch.setattr(sw.shutil, "which", lambda name: "/x/npm")
    monkeypatch.setattr(sw.subprocess, "run", fake_run)
    with pytest.raises(SystemExit) as stop:
        sw.build(tmp_path)
    assert calls == [(["ci", "--no-audit", "--no-fund"], tmp_path), (["run", "build"], tmp_path)]
    assert "npm run build failed (exit 3)" in str(stop.value)
    monkeypatch.setattr(sw.shutil, "which", lambda name: None)
    with pytest.raises(SystemExit, match="npm is not installed"):
        sw.build(tmp_path)
