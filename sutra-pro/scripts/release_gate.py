#!/usr/bin/env python3
"""The Sutra Pro final release gate (D514): verify prevalidated evidence and PROMOTE a prebuilt artifact in under ten seconds.

This is Level B. Level A (`sutra-pro-ci`, `scripts/release_evidence.py`) has already run the whole test matrix on the
candidate commit, built the immutable wheel, and sealed a signed evidence document. The gate does NOT rebuild, re-test or
reinstall anything. It only:

    1. load      read the evidence and confirm the artifact folder is there;
    2. signature the evidence is signed by a holder of the CI secret (HMAC-SHA256);
    3. commit    the evidence is for exactly the candidate commit (older evidence never validates a newer release);
    4. tests     every mandatory leg is present, ran on this commit, and passed, with no failures or errors;
    5. artifacts every artifact the evidence names is present and its bytes hash to the pinned sha256;
    6. compat    the version the tag/release claims matches the evidence and the wheel (the env/migration token);
    7. smoke     each wheel's own METADATA names the right package and version (a read, not an install);
    8. promote   copy the verified bytes into the output folder and write a signed promotion record.

A HARD DEADLINE bounds the whole run (default 10 s, wall-clock, monotonic). The deadline is checked before and after every
stage, and on POSIX a SIGALRM backstop interrupts even a stage that overruns. On the deadline, or on any failed check, the
gate ABORTS: it promotes nothing, so the current release is preserved, and it records the failing stage and the real
per-stage timings in the gate report. Promotion happens only as the last stage, after every check has passed.

    release_gate.py --evidence FILE --commit SHA --artifact-dir DIR --out DIR [--require-version X.Y.Z]
                    [--deadline 10] [--repo PATH] [--key-env SUTRA_EVIDENCE_KEY] [--report FILE]

Exit status: 0 promoted; 1 a check failed (nothing promoted, release preserved); 2 a bad command line; 4 the deadline was
exceeded (nothing promoted). The gate report (JSON) is written on every outcome.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from pathlib import Path
from typing import Callable, Optional

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import release_evidence as ev                                                  # noqa: E402

DEFAULT_DEADLINE_S = 10.0


class DeadlineExceeded(Exception):
    """The wall-clock budget ran out. Carries the stage that was running when it did."""

    def __init__(self, stage: str, elapsed: float):
        super().__init__(f"the {stage!r} stage exceeded the deadline after {elapsed:.3f}s")
        self.stage = stage
        self.elapsed = elapsed


class Deadline:
    """A monotonic wall-clock budget. `remaining()` never goes below zero; `guard()` raises once it is spent."""

    def __init__(self, seconds: float):
        self.seconds = seconds
        self.start = time.monotonic()

    def elapsed(self) -> float:
        return time.monotonic() - self.start

    def remaining(self) -> float:
        return max(0.0, self.seconds - self.elapsed())

    def guard(self, stage: str) -> None:
        if self.elapsed() >= self.seconds:
            raise DeadlineExceeded(stage, self.elapsed())


# ---------------------------------------------------------------- the stages (each returns problems; [] = ok)

def wheel_metadata(path: Path) -> dict:
    """The Name and Version a wheel declares, read from its `*.dist-info/METADATA` without installing it."""
    with zipfile.ZipFile(path) as zf:
        meta = [n for n in zf.namelist() if n.endswith(".dist-info/METADATA")]
        if len(meta) != 1:
            raise ValueError(f"{path.name}: expected exactly one dist-info/METADATA, found {len(meta)}")
        text = zf.read(meta[0]).decode("utf-8", "replace")
    fields: dict[str, str] = {}
    for line in text.splitlines():
        if not line or line[0] in " \t":
            continue
        if ": " in line:
            key, value = line.split(": ", 1)
            fields.setdefault(key.lower(), value.strip())
        if line.strip() == "":
            break
    return {"name": fields.get("name", ""), "version": fields.get("version", "")}


def _norm(name: str) -> str:
    return name.lower().replace("_", "-")


def stage_compat(doc: dict, require_version: Optional[str]) -> list[str]:
    """The version the release claims must match the evidence and be carried by every wheel it names. This is the
    env/migration compatibility token: the gate refuses to promote a wheel whose version is not the one validated."""
    problems: list[str] = []
    compat = doc.get("compat") or {}
    version = compat.get("version")
    if require_version is not None and version != require_version:
        problems.append(f"the release claims version {require_version}, the evidence validated {version!r}")
    if version:
        for name in (doc.get("artifacts") or {}):
            if name.endswith(".whl") and f"-{version}-" not in name and not name.startswith("sutra_pro-py3"):
                problems.append(f"wheel {name!r} does not carry the validated version {version}")
    else:
        problems.append("the evidence records no version to check the release against")
    return problems


def stage_smoke(doc: dict, artifact_dir: Path) -> list[str]:
    """Each versioned wheel's own METADATA names the sutra-pro package at the validated version. A read of the bytes
    that are about to ship, not an install: it catches a wheel swapped for a different package or version."""
    problems: list[str] = []
    version = (doc.get("compat") or {}).get("version")
    for name in sorted(doc.get("artifacts") or {}):
        if not name.endswith(".whl"):
            continue
        path = Path(artifact_dir) / name
        if not path.is_file():
            continue  # already reported by the artifacts stage
        try:
            meta = wheel_metadata(path)
        except (zipfile.BadZipFile, ValueError) as error:
            problems.append(f"{name}: {error}")
            continue
        if _norm(meta["name"]) != "sutra-pro":
            problems.append(f"{name}: METADATA names {meta['name']!r}, not sutra-pro")
        if version and meta["version"] != version:
            problems.append(f"{name}: METADATA version {meta['version']!r} is not the validated {version}")
    return problems


def stage_commit_exists(commit: str, repo: Optional[Path], budget: float) -> list[str]:
    """When a repository is given, the candidate commit must be a real commit object in it. Bounded by the remaining
    budget so a slow git never blows the deadline."""
    if repo is None:
        return []
    done = subprocess.run(["git", "-C", str(repo), "cat-file", "-e", f"{commit}^{{commit}}"],
                          capture_output=True, text=True, timeout=max(0.5, budget))
    if done.returncode != 0:
        return [f"commit {commit[:12]} is not an object in {repo}"]
    return []


# ---------------------------------------------------------------- promotion

def promote(doc: dict, commit: str, artifact_dir: Path, out_dir: Path, key: bytes, *, now: str) -> dict:
    """Copy the verified artifacts into `out_dir` and write a signed promotion record beside them. This is the only stage
    that writes anything a release consumes; it runs last, after every check has passed. The network publish of these
    exact bytes happens afterwards, outside the gate's budget."""
    out_dir.mkdir(parents=True, exist_ok=True)
    record = {
        "schema": "sutra-pro/promotion@1",
        "commit": commit,
        "promoted_at": now,
        "artifacts": dict(sorted((doc.get("artifacts") or {}).items())),
        "evidence_signature": (doc.get(ev.SIGNATURE_FIELD) or {}).get("value", ""),
        "evidence_commit": doc.get("commit"),
    }
    names = sorted(doc.get("artifacts") or {})
    # Build the whole promoted set in a private temp dir, then move each file into place at the very end. If a copy fails or the
    # deadline fires at any point — inside the loop, during the record write, or between moves — nothing a release reads is left
    # behind: the temp dir is removed, and any file already moved into out_dir is removed too. A later reader never sees a
    # truncated wheel or a promotion.json without its wheels.
    staging = Path(tempfile.mkdtemp(prefix=".promote-", dir=out_dir))
    placed: list[Path] = []
    try:
        for name in names:
            shutil.copyfile(Path(artifact_dir) / name, staging / name)
        (staging / "promotion.json").write_text(json.dumps(ev.sign(record, key), indent=2) + "\n", encoding="utf-8")
        for name in [*names, "promotion.json"]:
            dst = out_dir / name
            os.replace(staging / name, dst)
            placed.append(dst)
    except BaseException:                                  # a copy error or the deadline: leave nothing half-promoted behind
        for dst in placed:
            dst.unlink(missing_ok=True)
        raise
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    return {"promoted": names, "record": "promotion.json"}


# ---------------------------------------------------------------- the gate

def run_gate(
    evidence_path: Path,
    commit: str,
    artifact_dir: Path,
    out_dir: Path,
    *,
    key: bytes,
    deadline_s: float = DEFAULT_DEADLINE_S,
    require_version: Optional[str] = None,
    repo: Optional[Path] = None,
    now: Optional[str] = None,
) -> dict:
    """Run every stage under a hard deadline and return the gate report. Never raises for a check failure or a timeout:
    both are recorded, and nothing is promoted unless every stage passed inside the budget."""
    now = now or ev._now()
    if not (isinstance(deadline_s, (int, float)) and math.isfinite(deadline_s) and deadline_s >= 0):
        # a NaN or negative budget would compare false forever and switch the hard deadline off: refuse it instead
        return {"schema": "sutra-pro/gate-report@1", "commit": commit, "deadline_s": deadline_s, "evidence": str(evidence_path),
                "decision": "abort", "failing_stage": "load", "timed_out": False, "elapsed_s": 0.0, "stages": [], "promoted": [],
                "problems": [f"the deadline must be a finite number of seconds, 0 or more, not {deadline_s!r}"]}
    deadline = Deadline(deadline_s)
    timings: list[dict] = []
    current = {"stage": "load"}

    def stage(name: str, fn: Callable[[], list[str]]) -> list[str]:
        current["stage"] = name
        deadline.guard(name)
        start = time.monotonic()
        problems = fn()
        seconds = time.monotonic() - start
        timings.append({"stage": name, "seconds": round(seconds, 4), "ok": not problems})
        deadline.guard(name)
        return problems

    report: dict = {
        "schema": "sutra-pro/gate-report@1",
        "commit": commit,
        "deadline_s": deadline_s,
        "evidence": str(evidence_path),
        "decision": "abort",
        "failing_stage": None,
        "problems": [],
        "stages": timings,
        "promoted": [],
    }

    # arm a POSIX backstop so even a stage that overruns is interrupted at the deadline (Windows relies on the
    # before/after guards; the gate's stages are each bounded file reads, so an overrun there is already unlikely)
    armed = _arm_alarm(deadline_s, lambda: current["stage"])
    try:
        doc_box: dict = {}

        def load() -> list[str]:
            if not Path(artifact_dir).is_dir():
                return [f"the artifact folder {artifact_dir} does not exist"]
            try:
                doc_box["doc"] = json.loads(Path(evidence_path).read_text(encoding="utf-8"))
            except (OSError, ValueError) as error:
                return [f"cannot read the evidence {evidence_path}: {error}"]
            return []

        problems = stage("load", load)
        if problems:
            return _finish(report, "load", problems, deadline)
        doc = doc_box["doc"]

        for name, fn in (
            ("signature", lambda: ([] if ev.verify_signature(doc, key)[0] else [ev.verify_signature(doc, key)[1]])),
            ("schema", lambda: ev.check_schema(doc)),
            ("commit", lambda: ev.check_commit(doc, commit) + stage_commit_exists(commit, repo, deadline.remaining())),
            ("tests", lambda: ev.check_mandatory(doc, commit)),
            ("artifacts", lambda: ev.check_artifacts(doc, Path(artifact_dir))),
            ("compat", lambda: stage_compat(doc, require_version)),
            ("smoke", lambda: stage_smoke(doc, Path(artifact_dir))),
        ):
            problems = stage(name, fn)
            if problems:
                return _finish(report, name, problems, deadline)

        # every check passed inside the budget: promote (the only stage that writes release inputs)
        current["stage"] = "promote"
        deadline.guard("promote")
        start = time.monotonic()
        result = promote(doc, commit, Path(artifact_dir), Path(out_dir), key, now=now)
        timings.append({"stage": "promote", "seconds": round(time.monotonic() - start, 4), "ok": True})
        report["decision"] = "promote"
        report["promoted"] = result["promoted"]
        report["out_dir"] = str(out_dir)
        report["elapsed_s"] = round(deadline.elapsed(), 4)
        return report

    except DeadlineExceeded as timeout:
        report["timed_out"] = True
        return _finish(report, timeout.stage, [str(timeout)], deadline, timeout=True)
    except Exception as error:                                                 # noqa: BLE001 — any surprise aborts safely
        return _finish(report, current["stage"], [f"unexpected error in {current['stage']}: {error!r}"], deadline)
    finally:
        _disarm_alarm(armed, deadline.elapsed())


def _finish(report: dict, stage: str, problems: list[str], deadline: Deadline, *, timeout: bool = False) -> dict:
    report["decision"] = "abort"
    report["failing_stage"] = stage
    report["problems"] = problems
    report["timed_out"] = timeout
    report["elapsed_s"] = round(deadline.elapsed(), 4)
    return report


def _arm_alarm(seconds: float, current_stage: Callable[[], str]):
    # signal handlers can only be installed from the main thread; elsewhere (and on Windows) the before/after guards hold the line
    if not hasattr(signal, "SIGALRM") or threading.current_thread() is not threading.main_thread():
        return None
    state = {"done": False}

    def _raise(signum, frame):
        if state["done"]:                                  # a SIGALRM that arrives while we are tearing down is not a timeout
            return
        raise DeadlineExceeded(current_stage(), seconds)

    state["handler"] = signal.signal(signal.SIGALRM, _raise)
    # setitimer returns the timer it replaces as (delay_until_next, interval); remember it so an outer timer (pytest-timeout's
    # per-test SIGALRM, which also uses ITIMER_REAL) is restored on the way out instead of being silently cancelled by this gate
    state["prev_value"], state["prev_interval"] = signal.setitimer(signal.ITIMER_REAL, seconds)
    return state


def _disarm_alarm(state, elapsed: float = 0.0) -> None:
    if state is None:
        return
    state["done"] = True
    signal.setitimer(signal.ITIMER_REAL, 0)                # stop ours
    signal.signal(signal.SIGALRM, signal.SIG_IGN)          # ignore any SIGALRM already pending
    signal.signal(signal.SIGALRM, state["handler"])        # then restore the handler we replaced
    remaining = state["prev_value"] - elapsed
    if state["prev_value"] > 0 and remaining > 0:          # re-arm an outer timer for roughly what was left of it
        signal.setitimer(signal.ITIMER_REAL, remaining, state["prev_interval"])


# ---------------------------------------------------------------- the CLI

EXIT_PROMOTE, EXIT_CHECK, EXIT_USAGE, EXIT_TIMEOUT = 0, 1, 2, 4


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="release_gate.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--evidence", type=Path, required=True, help="the signed evidence document from validation")
    parser.add_argument("--commit", required=True, help="the release candidate commit (or HEAD with --repo)")
    parser.add_argument("--artifact-dir", type=Path, required=True, help="the folder holding the prebuilt artifacts")
    parser.add_argument("--out", type=Path, required=True, help="where the promoted artifacts and the promotion record go")
    parser.add_argument("--require-version", default=None, help="the version the release tag claims (checked against the evidence and the wheel)")
    parser.add_argument("--deadline", type=float, default=DEFAULT_DEADLINE_S, help=f"the wall-clock budget in seconds (default {DEFAULT_DEADLINE_S})")
    parser.add_argument("--repo", type=Path, default=None, help="a checkout to confirm the candidate commit exists in")
    parser.add_argument("--key-env", default="SUTRA_EVIDENCE_KEY", help="the environment variable holding the evidence key")
    parser.add_argument("--report", type=Path, default=None, help="where to write the gate report JSON (default: alongside --out)")
    args = parser.parse_args(argv)
    if not (math.isfinite(args.deadline) and args.deadline >= 0):
        print(f"error: --deadline must be a finite number of seconds, 0 or more, not {args.deadline}", file=sys.stderr)
        return EXIT_USAGE

    commit = args.commit
    if commit == "HEAD":
        if args.repo is None:
            print("error: --commit HEAD needs --repo to resolve it", file=sys.stderr)
            return EXIT_USAGE
        commit = subprocess.run(["git", "-C", str(args.repo), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()

    key = ev._read_key(args.key_env)
    report = run_gate(args.evidence, commit, args.artifact_dir, args.out, key=key,
                      deadline_s=args.deadline, require_version=args.require_version, repo=args.repo)

    report_path = args.report or (Path(args.out) / "gate-report.json")
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    elapsed = report.get("elapsed_s", 0.0)
    if report["decision"] == "promote":
        print(f"PROMOTE {commit[:12]} in {elapsed:.3f}s: {len(report['promoted'])} artifact(s) -> {args.out}")
        return EXIT_PROMOTE
    for problem in report["problems"]:
        print(f"gate: {problem}", file=sys.stderr)
    verb = "DEADLINE" if report.get("timed_out") else "ABORT"
    print(f"{verb} at stage {report['failing_stage']!r} after {elapsed:.3f}s (nothing promoted; the current release is preserved)", file=sys.stderr)
    return EXIT_TIMEOUT if report.get("timed_out") else EXIT_CHECK


if __name__ == "__main__":
    sys.exit(main())
