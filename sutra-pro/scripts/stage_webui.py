#!/usr/bin/env python3
"""Stage the built React app into the package, so the wheel carries it (D566).

    scripts/py scripts/stage_webui.py            copy webui/dist to sutra_app/webui_dist (the app must be built)
    scripts/py scripts/stage_webui.py --build    run `npm ci` and `npm run build` in webui/ first
    scripts/py scripts/stage_webui.py --clean    remove sutra_app/webui_dist again

Why a copy: setuptools ships only what sits inside the package folder, and webui/dist sits beside it. pyproject.toml lists
`webui_dist/**/*` as package data of sutra_app and MANIFEST.in puts it in the source distribution, so `uv build` (the sdist first, then the
wheel from that sdist) carries the app, and scripts/check_wheel.py fails a wheel that does not hold it. The folder is ignored by git and
exists only from this script until the build is done (scripts/install_local.sh removes it again).

What it does to the app: it copies every file but the source maps (`*.map`: 7 of the 10 MB, only a developer's browser asks for them) and
hidden files, and it REPLACES the folder whole, so a file of an older build never survives. It refuses an app that is not one: no
index.html, an index.html without the one `<!--SUTRA-BOOT-->` marker the server injects its launch token at (the page would load without a
token), or no JavaScript. It writes nothing outside sutra_app/webui_dist. Exit 0 staged or cleaned, 1 the app is not usable, 2 a bad command line.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "webui" / "dist"
DEST = ROOT / "sutra_app" / "webui_dist"
BOOT_MARKER = "<!--SUTRA-BOOT-->"           # sutra_app/webhost/boot.py BOOT_MARKER: tests/release/test_stage_webui.py keeps the two the same


def problems_of(dist: Path) -> list[str]:
    """Why `dist` is not a built app the server can serve; an empty list when it is one."""
    index = dist / "index.html"
    if not index.is_file():
        return [f"{dist} has no index.html: build the app first (`npm ci && npm run build` in webui/, or --build)"]
    found = index.read_text(encoding="utf-8").count(BOOT_MARKER)
    problems = [f"{index} holds {BOOT_MARKER} {found} time(s), not once: the server injects its launch token there"] if found != 1 else []
    if not any(dist.joinpath("assets").glob("*.js")):
        problems.append(f"{dist / 'assets'} holds no .js file: the build is not complete")
    return problems


def stage(dist: Path | None = None, dest: Path | None = None) -> list[str]:
    """Replace `dest` (default: sutra_app/webui_dist) by a copy of `dist` (default: webui/dist) without source maps or hidden files; the staged files as posix
    paths relative to it. A build that is not usable leaves `dest` as it was."""
    dist, dest = DIST if dist is None else dist, DEST if dest is None else dest
    problems = problems_of(dist)
    if problems:
        raise SystemExit("\n".join(problems))
    keep = sorted(p for p in dist.rglob("*") if p.is_file() and p.suffix != ".map" and not any(part.startswith(".") for part in p.relative_to(dist).parts))
    if dest.exists():
        shutil.rmtree(dest)
    for source in keep:
        target = dest / source.relative_to(dist)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
    return [p.relative_to(dist).as_posix() for p in keep]


def build(webui: Path | None = None) -> None:
    """`npm ci` then `npm run build` in webui/ (the install scripts run on purpose: esbuild and vite fetch their own platform binary)."""
    webui = ROOT / "webui" if webui is None else webui
    npm = shutil.which("npm")
    if npm is None:
        raise SystemExit("npm is not installed: build the app on a machine with Node 22 or newer")
    for args in (["ci", "--no-audit", "--no-fund"], ["run", "build"]):
        done = subprocess.run([npm, *args], cwd=webui)
        if done.returncode != 0:
            raise SystemExit(f"npm {' '.join(args)} failed (exit {done.returncode})")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="stage_webui.py", description="Stage the built React app into the package (D566).")
    what = parser.add_mutually_exclusive_group()
    what.add_argument("--build", action="store_true", help="run `npm ci` and `npm run build` in webui/ first")
    what.add_argument("--clean", action="store_true", help="remove the staged copy instead")
    args = parser.parse_args(argv)
    if args.clean:
        shutil.rmtree(DEST, ignore_errors=True)
        print(f"removed {DEST.relative_to(ROOT)}")
        return 0
    if args.build:
        build()
    files = stage()
    print(f"staged {len(files)} files of webui/dist into {DEST.relative_to(ROOT)} (no source maps)")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit as stop:
        if isinstance(stop.code, str):          # a refusal: the reason on stderr, status 1
            print(f"stage_webui.py: {stop.code}", file=sys.stderr)
            sys.exit(1)
        raise
