#!/usr/bin/env python3
"""Commit- and checksum-pinned release evidence for Sutra Pro (D514).

Level A (pre-release validation, `sutra-pro-ci`) emits ONE signed evidence document per commit; Level B (the release
gate, `scripts/release_gate.py`) verifies it and promotes a prebuilt artifact without rebuilding or re-testing.

The evidence pins, for one commit:
  - `commit`     the exact 40-hex SHA the tests ran on;
  - `artifacts`  name -> sha256 of every release asset the gate may promote;
  - `legs`       one row per test leg (os x shard: the legs that run pytest and write a junit): its result, test counts,
                 the junit's sha256 and the sha256 of its sorted test-id list, and the toolchain the leg ran on. The
                 `desktop` and `package` jobs write no fragment; the CI job that seals the evidence needs them to have
                 passed, so evidence exists only when they did;
  - `mandatory`  the legs that MUST be present and passed before a release (CI names all twelve, one by one);
  - `compat`     the version and python requirement the artifact needs (the env/migration token the gate re-checks);
  - `signature`  HMAC-SHA256 over the canonical (sorted-key) JSON of everything above.

THE CORE GUARANTEE. A pass on an older commit can never validate a newer release: the gate compares `commit` with the
candidate commit AND `artifacts[name]` with the sha256 of the bytes it is about to promote; both must match. The
signature proves the document was sealed by a holder of the CI secret (`SUTRA_EVIDENCE_KEY`), i.e. by CI and not by an
arbitrary pull request. `alg` is recorded so a cosign/OIDC signer can replace the HMAC later without changing readers.

CLI (every path is offline and deterministic):
    release_evidence.py leg    --out DIR --leg NAME --commit SHA --junit FILE [--shard i/n] [--env k=v ...]
    release_evidence.py seal   --out FILE --commit SHA --legs DIR --mandatory NAME,... [--artifact FILE ...]
                               [--version X.Y.Z] [--python-requires SPEC] [--run-url URL] [--key-env NAME]
    release_evidence.py verify --evidence FILE --commit SHA [--artifact-dir DIR] [--key-env NAME]

Exit status: 0 ok; 1 a check failed (one line per problem on stderr); 2 a bad command line.
"""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
import sys
from pathlib import Path
from typing import Iterable, Optional, Sequence
from xml.etree import ElementTree

SCHEMA = "sutra-pro/release-evidence@1"
SIG_ALG = "hmac-sha256"
# The field the signature covers everything-except; also the one place a reader must drop before re-hashing.
SIGNATURE_FIELD = "signature"


# ---------------------------------------------------------------- hashing (pure)

def sha256_file(path: Path, _chunk: int = 1 << 20) -> str:
    """The hex SHA-256 of a file, read in chunks so a large artifact never loads whole."""
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(_chunk), b""):
            digest.update(block)
    return digest.hexdigest()


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def canonical(doc: dict) -> bytes:
    """The bytes the signature is taken over: the document without its `signature` field, keys sorted, no spaces,
    ASCII-escaped. Two documents that differ only in key order or whitespace hash the same; any change to a value does not."""
    body = {key: value for key, value in doc.items() if key != SIGNATURE_FIELD}
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")


# ---------------------------------------------------------------- signing (pure)

def key_id(key: bytes) -> str:
    """A short, non-secret handle for a key: the first 8 hex of sha256(key). It names which key signed without
    revealing it, so two evidence documents can be told apart when a key is rotated."""
    return hashlib.sha256(key).hexdigest()[:8]


def sign(doc: dict, key: bytes) -> dict:
    """Return `doc` with a `signature` field (HMAC-SHA256 over `canonical(doc)`). The input is not mutated."""
    if not key:
        raise ValueError("an evidence document cannot be signed with an empty key")
    value = hmac.new(key, canonical(doc), hashlib.sha256).hexdigest()
    signed = dict(doc)
    signed[SIGNATURE_FIELD] = {"alg": SIG_ALG, "key_id": key_id(key), "value": value}
    return signed


def verify_signature(doc: dict, key: bytes) -> tuple[bool, str]:
    """(ok, message). Fails closed: an empty key, a missing or malformed signature, an unknown algorithm, or any value
    mismatch is a failure. The comparison is constant-time."""
    if not key:
        return False, "no evidence key: cannot verify a signed document (set the key environment variable)"
    sig = doc.get(SIGNATURE_FIELD)
    if not isinstance(sig, dict) or "value" not in sig:
        return False, "the evidence has no signature"
    if sig.get("alg") != SIG_ALG:
        return False, f"unknown signature algorithm {sig.get('alg')!r} (this reader verifies {SIG_ALG})"
    expected = hmac.new(key, canonical(doc), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, str(sig.get("value"))):
        return False, "the evidence signature does not match (wrong key, or the document was changed after it was signed)"
    return True, f"signature ok ({SIG_ALG}, key {sig.get('key_id')})"


# ---------------------------------------------------------------- junit (pure)

def parse_junit(path: Path) -> dict:
    """Read a pytest `--junitxml` file into {tests, failures, errors, skipped, ids}. Accepts a <testsuites> wrapper or a
    bare <testsuite>. `ids` is the sorted list of `classname::name` for every testcase (the record of what ran)."""
    root = ElementTree.parse(path).getroot()
    suites = [root] if root.tag == "testsuite" else list(root.iter("testsuite"))
    tests = failures = errors = skipped = 0
    ids: list[str] = []
    for suite in suites:
        tests += int(suite.get("tests", 0))
        failures += int(suite.get("failures", 0))
        errors += int(suite.get("errors", 0))
        skipped += int(suite.get("skipped", 0))
    for case in root.iter("testcase"):
        classname, name = case.get("classname", ""), case.get("name", "")
        ids.append(f"{classname}::{name}" if classname else name)
    return {"tests": tests, "failures": failures, "errors": errors, "skipped": skipped, "ids": sorted(ids)}


# ---------------------------------------------------------------- building evidence (pure)

def leg_result(counts: dict) -> str:
    """A leg passed only when nothing failed or errored. Skips (opt-in suites, platform skips) are fine."""
    return "passed" if counts["failures"] == 0 and counts["errors"] == 0 else "failed"


def leg_fragment(leg: str, commit: str, junit_path: Path, *, shard: Optional[str] = None, env: Optional[dict] = None) -> dict:
    """One leg's result fragment, built from its junit file. `junit_sha256` pins the exact report; `ids_sha256` pins the
    set of tests that ran, so a later reader can tell if the suite was trimmed."""
    counts = parse_junit(junit_path)
    ids_text = "\n".join(counts["ids"])
    return {
        "id": leg,
        "commit": commit,
        "result": leg_result(counts),
        "tests": counts["tests"],
        "failures": counts["failures"],
        "errors": counts["errors"],
        "skipped": counts["skipped"],
        "shard": shard,
        "env": env or {},
        "junit_sha256": sha256_file(junit_path),
        "ids_sha256": sha256_text(ids_text),
    }


def seal(
    commit: str,
    legs: Sequence[dict],
    *,
    mandatory: Sequence[str],
    artifacts: Optional[dict] = None,
    version: Optional[str] = None,
    python_requires: Optional[str] = None,
    generated_at: str,
    run_url: str = "",
) -> dict:
    """Assemble the unsigned evidence document. Totals are summed from the legs; `os_legs` is the set of toolchains the
    legs reported. Raises ValueError when a leg names a different commit (evidence is for one commit only)."""
    for leg in legs:
        if leg.get("commit") != commit:
            raise ValueError(f"leg {leg.get('id')!r} is for commit {leg.get('commit')!r}, not {commit!r}")
    for name in (artifacts or {}):
        if not plain_name(name):
            raise ValueError(f"artifact name {name!r} is not a plain file name")
    totals = {key: sum(int(leg.get(key, 0)) for leg in legs) for key in ("tests", "failures", "errors", "skipped")}
    all_ids = sorted(f"{leg['id']}:{leg.get('ids_sha256', '')}" for leg in legs)
    doc = {
        "schema": SCHEMA,
        "commit": commit,
        "generated_at": generated_at,
        "artifacts": dict(sorted((artifacts or {}).items())),
        "mandatory": sorted(set(mandatory)),
        "compat": {"version": version, "python_requires": python_requires},
        "legs": sorted((_compact_leg(leg) for leg in legs), key=lambda leg: leg["id"]),
        "totals": totals,
        "legs_ids_sha256": sha256_text("\n".join(all_ids)),
        "validator": {"workflow": "sutra-pro-ci", "run_url": run_url},
    }
    return doc


def _compact_leg(leg: dict) -> dict:
    """A leg as the sealed document stores it: everything but the full id list (the ids live, hash-pinned, in the junit
    the leg uploaded; `ids_sha256` here is enough to detect a trimmed suite)."""
    return {key: value for key, value in leg.items() if key != "ids"}


# ---------------------------------------------------------------- verifying evidence (pure)

def check_schema(doc: dict) -> list[str]:
    if doc.get("schema") != SCHEMA:
        return [f"evidence schema is {doc.get('schema')!r}, this reader knows {SCHEMA!r}"]
    return []


def check_commit(doc: dict, commit: str) -> list[str]:
    """The evidence is for exactly this commit. This is the guarantee that a pass on an older commit never validates a
    newer release."""
    claimed = str(doc.get("commit", ""))
    if claimed != commit:
        return [f"evidence is for commit {claimed[:12] or '(none)'}, the release candidate is {commit[:12]} "
                f"(a pass on another commit never validates this one)"]
    return []


def plain_name(name: str) -> bool:
    """An artifact name the gate may join onto a folder: one file name, no separator of either system, not `.`/`..`, no NUL.
    The evidence is signed, so this is defence in depth: a name can never walk the gate out of the folder it reads or writes."""
    return (isinstance(name, str) and name not in ("", ".", "..") and "/" not in name and "\\" not in name
            and "\x00" not in name and os.path.basename(name) == name)


def check_mandatory(doc: dict, commit: str) -> list[str]:
    """Every mandatory leg is present, ran on this commit, and passed; the evidence names at least one mandatory leg and
    records at least one test; and the totals carry no failure or error. An empty list or a zero-test run validates nothing."""
    problems: list[str] = []
    if not doc.get("mandatory"):
        problems.append("the evidence names no mandatory leg, so it proves nothing about what ran")
    if int((doc.get("totals") or {}).get("tests", 0)) <= 0:
        problems.append("the evidence records no test at all")
    legs = {leg.get("id"): leg for leg in doc.get("legs", [])}
    for name in sorted(set(doc.get("mandatory", []))):
        leg = legs.get(name)
        if leg is None:
            problems.append(f"mandatory leg {name!r} is missing from the evidence")
        elif leg.get("result") != "passed":
            problems.append(f"mandatory leg {name!r} did not pass (result={leg.get('result')!r}, "
                            f"failures={leg.get('failures')}, errors={leg.get('errors')})")
        elif leg.get("commit") != commit:
            problems.append(f"mandatory leg {name!r} ran on {str(leg.get('commit'))[:12]}, not the candidate {commit[:12]}")
    totals = doc.get("totals", {})
    if int(totals.get("failures", 0)) or int(totals.get("errors", 0)):
        problems.append(f"evidence records {totals.get('failures')} failure(s) and {totals.get('errors')} error(s)")
    return problems


def check_artifacts(doc: dict, artifact_dir: Path) -> list[str]:
    """Every artifact the evidence names is present in `artifact_dir` and its bytes hash to the pinned sha256."""
    problems: list[str] = []
    for name, want in sorted((doc.get("artifacts") or {}).items()):
        if not plain_name(name):
            problems.append(f"artifact name {name!r} is not a plain file name")
            continue
        path = Path(artifact_dir) / name
        if not path.is_file():
            problems.append(f"artifact {name!r} named by the evidence is not in {artifact_dir}")
            continue
        got = sha256_file(path)
        if not hmac.compare_digest(got, str(want)):
            problems.append(f"artifact {name!r} checksum mismatch: evidence {str(want)[:16]}..., file {got[:16]}...")
    return problems


def check_evidence(
    doc: dict,
    commit: str,
    *,
    key: bytes,
    artifact_dir: Optional[Path] = None,
) -> list[str]:
    """Every reason this evidence does not validate a release of `commit`, in order (empty list = ok). The gate runs the
    same checks as timed, individually-named stages; this is the one-shot composition the `verify` CLI uses."""
    ok, message = verify_signature(doc, key)
    if not ok:
        return [message]  # an unverified document says nothing: stop here rather than trust its fields
    problems = check_schema(doc) + check_commit(doc, commit) + check_mandatory(doc, commit)
    if artifact_dir is not None:
        problems += check_artifacts(doc, artifact_dir)
    return problems


# ---------------------------------------------------------------- the CLI

def _read_key(key_env: str) -> bytes:
    return os.environ.get(key_env, "").encode("utf-8")


def _kv(pairs: Iterable[str]) -> dict:
    out = {}
    for pair in pairs:
        if "=" not in pair:
            raise SystemExit(f"--env expects key=value, got {pair!r}")
        key, value = pair.split("=", 1)
        out[key] = value
    return out


def _now() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="release_evidence.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)

    leg = sub.add_parser("leg", help="write one leg's result fragment from its junit file")
    leg.add_argument("--out", type=Path, required=True, help="the directory to write <leg>.json into")
    leg.add_argument("--leg", required=True, help="the leg name, e.g. test:ubuntu-latest:1of4")
    leg.add_argument("--commit", required=True)
    leg.add_argument("--junit", type=Path, required=True)
    leg.add_argument("--shard", default=None, help="i/n, when this leg ran one shard")
    leg.add_argument("--env", action="append", default=[], metavar="k=v", help="a toolchain fact, repeatable (os=..., python=...)")

    seal_p = sub.add_parser("seal", help="assemble and sign the evidence from the leg fragments")
    seal_p.add_argument("--out", type=Path, required=True)
    seal_p.add_argument("--commit", required=True)
    seal_p.add_argument("--legs", type=Path, required=True, help="a directory of <leg>.json fragments")
    seal_p.add_argument("--mandatory", required=True, help="comma-separated leg names that must be present and passed (name them all: a missing fragment then fails)")
    seal_p.add_argument("--artifact", action="append", default=[], type=Path, help="a release asset to pin by sha256, repeatable")
    seal_p.add_argument("--version", default=None)
    seal_p.add_argument("--python-requires", default=None)
    seal_p.add_argument("--run-url", default="")
    seal_p.add_argument("--key-env", default="SUTRA_EVIDENCE_KEY")

    ver = sub.add_parser("verify", help="check evidence against a candidate commit and artifacts")
    ver.add_argument("--evidence", type=Path, required=True)
    ver.add_argument("--commit", required=True)
    ver.add_argument("--artifact-dir", type=Path, default=None)
    ver.add_argument("--key-env", default="SUTRA_EVIDENCE_KEY")

    args = parser.parse_args(argv)

    if args.cmd == "leg":
        fragment = leg_fragment(args.leg, args.commit, args.junit, shard=args.shard, env=_kv(args.env))
        args.out.mkdir(parents=True, exist_ok=True)
        safe = args.leg.replace("/", "_").replace(":", "_")
        (args.out / f"{safe}.json").write_text(json.dumps(fragment, indent=2) + "\n", encoding="utf-8")
        print(f"{args.leg}: {fragment['result']} ({fragment['tests']} tests, {fragment['failures']} failures)")
        return 0

    if args.cmd == "seal":
        key = _read_key(args.key_env)
        if not key:
            print(f"error: {args.key_env} is empty: cannot sign evidence", file=sys.stderr)
            return 1
        legs = [json.loads(path.read_text(encoding="utf-8")) for path in sorted(args.legs.glob("*.json"))]
        if not legs:
            print(f"error: no leg fragments in {args.legs}", file=sys.stderr)
            return 1
        artifacts = {path.name: sha256_file(path) for path in args.artifact}
        mandatory = [name for name in args.mandatory.split(",") if name]
        try:
            doc = seal(args.commit, legs, mandatory=mandatory, artifacts=artifacts,
                       version=args.version, python_requires=args.python_requires, generated_at=_now(), run_url=args.run_url)
        except ValueError as error:
            print(f"error: {error}", file=sys.stderr)
            return 1
        signed = sign(doc, key)
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(signed, indent=2) + "\n", encoding="utf-8")
        print(f"sealed {args.out} for {args.commit[:12]}: {len(legs)} legs, {len(artifacts)} artifact(s), "
              f"{doc['totals']['tests']} tests")
        return 0

    if args.cmd == "verify":
        key = _read_key(args.key_env)
        doc = json.loads(args.evidence.read_text(encoding="utf-8"))
        problems = check_evidence(doc, args.commit, key=key, artifact_dir=args.artifact_dir)
        for problem in problems:
            print(f"evidence: {problem}", file=sys.stderr)
        if problems:
            return 1
        print(f"evidence ok for {args.commit[:12]}: {len(doc.get('legs', []))} legs, "
              f"{len(doc.get('artifacts') or {})} artifact(s) checksum-matched")
        return 0

    return 2


if __name__ == "__main__":
    sys.exit(main())
