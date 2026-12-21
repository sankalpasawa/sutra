"""D791: how often the validator refused a plan's rows, by rule, over every run of a data folder (SUT-80 part 5).

Each run already records `validator_rejections_by_rule` in its summary.json (D633); this adds them up, so the rule Adaptation
breaks most often shows. Reads only; writes nothing.

    scripts/py scripts/refusals_by_rule.py                      the app's data (~/.sutra-pro)
    scripts/py scripts/refusals_by_rule.py ~/.sutra-pro-beta    the beta's
    scripts/py scripts/refusals_by_rule.py --team pulse-slack-28
"""
from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path


def totals(data_dir: Path, team: str | None = None) -> tuple[Counter, int, int]:
    """(refusals by rule, runs read, runs with at least one refusal). A summary that cannot be read, or holds no counts, is skipped."""
    by_rule: Counter = Counter()
    runs = refused = 0
    for summary in sorted(Path(data_dir).glob(f"departments/{team or '*'}/runs/*/summary.json")):
        try:
            counts = json.loads(summary.read_text(encoding="utf-8")).get("validator_rejections_by_rule")
        except (OSError, ValueError, AttributeError):
            continue
        runs += 1
        if not isinstance(counts, dict):
            continue
        good = {str(k): v for k, v in counts.items() if isinstance(v, int) and not isinstance(v, bool) and v > 0}
        by_rule.update(good)
        refused += bool(good)
    return by_rule, runs, refused


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("data_dir", nargs="?", default=str(Path.home() / ".sutra-pro"))
    ap.add_argument("--team", help="one team's folder name (departments/<team>)")
    args = ap.parse_args(argv)
    by_rule, runs, refused = totals(Path(args.data_dir).expanduser(), args.team)
    print(f"{runs} runs read, {refused} with refusals, {sum(by_rule.values())} refusals")
    for rule, n in by_rule.most_common():
        print(f"{n:6}  {rule}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
