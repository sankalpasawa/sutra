"""Before a merge: which decision (Dnnn) and engine patch (Pnnn) numbers this branch added that the other branch also uses.

Two branches that each take "the next free number" clash at merge time (D681-D688 had to become D685-D692 by hand). This script only
reports: the clashes, each with the title on both sides, and the next free numbers. The renumbering stays a person's (or an agent's Edit
tool's) work, because it touches test files.

    scripts/py scripts/check_ids.py                 # against origin/main
    scripts/py scripts/check_ids.py --base main     # against another ref

Exit 0 when nothing clashes, 1 when something does, 2 when git cannot read a ref.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DECISIONS = "docs/DECISIONS.md"
VENDOR = "scripts/vendor_j2.py"
D_RE = re.compile(r"^## (D\d+) — (.*)$", re.M)
P_RE = re.compile(r"^(P\d+)_EDITS = \(\s*#\s*(.*)$", re.M)


def read(ref: str | None, path: str) -> str:
    """The file at `ref` (git show), or in the working tree when ref is None. '' when the file is not there."""
    if ref is None:
        p = ROOT / path
        return p.read_text(encoding="utf-8") if p.exists() else ""
    rel = (Path("sutra-pro") / path).as_posix() if (ROOT.name == "sutra-pro") else path
    out = subprocess.run(["git", "show", f"{ref}:{rel}"], cwd=ROOT, capture_output=True, text=True)
    return out.stdout if out.returncode == 0 else ""


def ids(text: str, pattern: re.Pattern) -> dict[str, str]:
    return {m.group(1): m.group(2).strip() for m in pattern.finditer(text)}


def merge_base(base: str) -> str:
    out = subprocess.run(["git", "merge-base", "HEAD", base], cwd=ROOT, capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit(f"git cannot find the merge base of HEAD and {base}: {out.stderr.strip()}")
    return out.stdout.strip()


def clashes(mine: dict[str, str], old: dict[str, str], theirs: dict[str, str]) -> list[tuple[str, str, str]]:
    """The numbers this branch added (not at the merge base) that the other branch has with another title."""
    return [(k, mine[k], theirs[k]) for k in sorted(mine, key=lambda k: int(k[1:])) if k not in old and k in theirs and theirs[k] != mine[k]]


def next_free(*sets: dict[str, str]) -> int:
    return max((int(k[1:]) for s in sets for k in s), default=0) + 1


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--base", default="origin/main")
    a = ap.parse_args()
    if subprocess.run(["git", "rev-parse", "--verify", a.base], cwd=ROOT, capture_output=True).returncode != 0:
        print(f"git cannot read {a.base}", file=sys.stderr)
        return 2
    mb, found = merge_base(a.base), 0
    for path, pattern, kind in ((DECISIONS, D_RE, "decision"), (VENDOR, P_RE, "patch")):
        mine, old, theirs = (ids(read(r, path), pattern) for r in (None, mb, a.base))
        hit = clashes(mine, old, theirs)
        found += len(hit)
        for k, here, there in hit:
            print(f"{k} ({kind}) is on both branches:\n  here:  {here[:100]}\n  {a.base}: {there[:100]}")
        print(f"next free {kind} number on both branches: {kind[0].upper()}{next_free(mine, theirs)}")
    print("no clash" if not found else f"{found} clash(es): renumber this branch's ones from the next free numbers")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
