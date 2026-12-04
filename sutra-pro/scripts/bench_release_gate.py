#!/usr/bin/env python3
"""Measure the Sutra Pro release gate and the test sharding, for real (D514). Prints JSON; fabricates nothing.

    scripts/py scripts/bench_release_gate.py                      gate timings against a crafted ~10 MB wheel
    scripts/py scripts/bench_release_gate.py --wheel dist/x.whl   use a real built wheel instead
    scripts/py scripts/bench_release_gate.py --iters 200          more samples
    scripts/py scripts/bench_release_gate.py --shard-proxy        also time a 4-way shard split of an offline test subset

The gate numbers are reproducible on any machine (no network, no GitHub). The shard proxy runs a small, deterministic,
offline subset of the suite as one job and then as four shards, so the wall-clock reduction it reports is real but bounded
by the subset; the full suite splits more evenly, and CI runs the legs concurrently (so its wall-clock is the slowest leg).
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import release_evidence as ev                                                  # noqa: E402

KEY = b"release-gate-bench-key"
COMMIT = "b" * 40
VERSION = "0.9.0"
OFFLINE_SUBSET = [
    "tests/release/test_release_evidence.py", "tests/release/test_release_gate.py",
    "tests/release/test_workflows_yaml.py", "tests/release/test_release_tag.py",
    "tests/release/test_check_wheel.py", "tests/test_diagram_decisions.py", "tests/test_build_plan.py",
]


def crafted_wheel(path: Path, mb: int = 10) -> Path:
    """A wheel-shaped zip with a real dist-info/METADATA and ~mb of payload, so hashing costs what a real wheel costs."""
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr(f"sutra_pro-{VERSION}.dist-info/METADATA", f"Metadata-Version: 2.1\nName: sutra-pro\nVersion: {VERSION}\n")
        zf.writestr("sutra_app/_payload.bin", os.urandom(mb * 1024 * 1024))
    return path


def pct(xs, p):
    xs = sorted(xs)
    return xs[max(0, min(len(xs) - 1, round((p / 100) * (len(xs) - 1))))]


def summary(name, xs):
    return {"trial": name, "n": len(xs), "min_s": round(min(xs), 4), "median_s": round(statistics.median(xs), 4),
            "p95_s": round(pct(xs, 95), 4), "max_s": round(max(xs), 4)}


def build_evidence(work: Path, wheel: Path) -> Path:
    junit = work / "junit.xml"
    junit.write_text('<testsuite tests="210" failures="0" errors="0" skipped="18">'
                     + "".join(f'<testcase classname="tests.m{i}" name="t{i}"/>' for i in range(210)) + "</testsuite>")
    legs = [ev.leg_fragment(f"test:{osn}:{s}of4", COMMIT, junit, shard=f"{s}/4", env={"os": osn})
            for osn in ("ubuntu-latest", "macos-15", "windows-latest") for s in (1, 2, 3, 4)]
    doc = ev.seal(COMMIT, legs, mandatory=[leg["id"] for leg in legs],
                  artifacts={wheel.name: ev.sha256_file(wheel)}, version=VERSION,
                  python_requires=">=3.11", generated_at=ev._now())
    evidence = work / "evidence.json"
    evidence.write_text(json.dumps(ev.sign(doc, KEY)))
    return evidence


def gate_trials(iters: int, wheel_path: Path | None) -> dict:
    import release_gate
    work = Path(tempfile.mkdtemp(prefix="gate-bench-"))
    arts = work / "dist"
    arts.mkdir()
    wheel = arts / (wheel_path.name if wheel_path else f"sutra_pro-{VERSION}-py3-none-any.whl")
    if wheel_path:
        shutil.copyfile(wheel_path, wheel)
    else:
        crafted_wheel(wheel)
    evidence = build_evidence(work, wheel)
    os.environ["SUTRA_EVIDENCE_KEY"] = KEY.decode()
    results = []

    xs = []
    for i in range(iters):
        t = time.perf_counter()
        rep = release_gate.run_gate(evidence, COMMIT, arts, work / f"ip{i}", key=KEY, require_version=VERSION)
        xs.append(time.perf_counter() - t)
        assert rep["decision"] == "promote", rep
    results.append(summary("in-process gate (promote)", xs))

    cli = [str(HERE / "release_gate.py"), "--evidence", str(evidence), "--commit", COMMIT,
           "--artifact-dir", str(arts), "--require-version", VERSION]
    xs = []
    for i in range(max(10, iters // 3)):
        t = time.perf_counter()
        cp = subprocess.run([str(HERE / "py"), *cli, "--out", str(work / f"cli{i}")], capture_output=True, text=True)
        xs.append(time.perf_counter() - t)
        assert cp.returncode == 0, cp.stderr
    results.append(summary("full CLI subprocess (promote, incl. interpreter start)", xs))

    xs = []
    for i in range(max(10, iters // 5)):
        t = time.perf_counter()
        cp = subprocess.run([str(HERE / "py"), *cli[:4], "0" * 40, *cli[5:], "--out", str(work / f"bad{i}")],
                            capture_output=True, text=True)
        xs.append(time.perf_counter() - t)
        assert cp.returncode == 1, cp.returncode
    results.append(summary("full CLI subprocess (abort: wrong commit)", xs))

    return {"wheel": wheel.name, "wheel_bytes": wheel.stat().st_size, "evidence_bytes": evidence.stat().st_size,
            "legs_in_evidence": 12, "deadline_s": 10.0, "trials": results}


def shard_proxy() -> dict:
    def run(shard_env):
        env = {k: v for k, v in os.environ.items() if not k.startswith("SUTRA_SHARD")}
        env.update(shard_env)
        t = time.perf_counter()
        subprocess.run([str(HERE / "py"), "-m", "pytest", *OFFLINE_SUBSET, "-q", "-p", "no:cacheprovider"],
                       cwd=str(ROOT), capture_output=True, text=True, env=env)
        return round(time.perf_counter() - t, 3)

    full = run({})
    shards = [{"shard": f"{i}/4", "seconds": run({"SUTRA_SHARD_INDEX": str(i), "SUTRA_SHARD_TOTAL": "4"})} for i in (1, 2, 3, 4)]
    slowest = max(s["seconds"] for s in shards)
    return {"subset_files": len(OFFLINE_SUBSET), "full_1job_seconds": full, "shards": shards,
            "slowest_shard_seconds": slowest, "wallclock_reduction_x": round(full / slowest, 2)}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--iters", type=int, default=100)
    parser.add_argument("--wheel", type=Path, default=None, help="a real built wheel (default: a crafted ~10 MB one)")
    parser.add_argument("--shard-proxy", action="store_true")
    args = parser.parse_args(argv)
    report = {"python": sys.version.split()[0], "gate": gate_trials(args.iters, args.wheel)}
    if args.shard_proxy:
        report["sharding"] = shard_proxy()
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
