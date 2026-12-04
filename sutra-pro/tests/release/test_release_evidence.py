"""scripts/release_evidence.py (D514): commit- and checksum-pinned, signed release evidence.

The signature is proved tamper-evident (a changed value, a wrong key, a missing or re-algorithmed signature all fail), the
junit parser is proved on both document shapes, and the checks are proved to refuse the one thing the whole design exists to
refuse: evidence sealed on one commit validating a release of another.
"""
import json
import sys
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import release_evidence as ev                                                   # noqa: E402

COMMIT = "a" * 40
OTHER = "b" * 40
KEY = b"an-evidence-key-for-tests"


# ---------------------------------------------------------------- hashing and canonical form

def test_sha256_file_and_text_are_the_standard_digests(tmp_path):
    f = tmp_path / "x.bin"
    f.write_bytes(b"sutra")
    import hashlib
    assert ev.sha256_file(f) == hashlib.sha256(b"sutra").hexdigest()
    assert ev.sha256_text("sutra") == hashlib.sha256(b"sutra").hexdigest()


def test_canonical_drops_the_signature_and_is_independent_of_key_order():
    a = {"b": 1, "a": 2, "signature": {"value": "x"}}
    b = {"a": 2, "b": 1, "signature": {"value": "totally-different"}}
    assert ev.canonical(a) == ev.canonical(b)
    assert b"signature" not in ev.canonical(a)


# ---------------------------------------------------------------- signing

def test_sign_then_verify_round_trips():
    doc = {"schema": ev.SCHEMA, "commit": COMMIT}
    signed = ev.sign(doc, KEY)
    assert signed["signature"]["alg"] == ev.SIG_ALG
    assert signed["signature"]["key_id"] == ev.key_id(KEY)
    ok, message = ev.verify_signature(signed, KEY)
    assert ok, message


def test_sign_does_not_mutate_its_input():
    doc = {"commit": COMMIT}
    ev.sign(doc, KEY)
    assert "signature" not in doc


def test_a_changed_value_breaks_the_signature():
    signed = ev.sign({"commit": COMMIT, "mandatory": ["x"]}, KEY)
    signed["commit"] = OTHER                                   # tamper after signing
    ok, message = ev.verify_signature(signed, KEY)
    assert not ok and "does not match" in message


@pytest.mark.parametrize("doc,why", [
    ({}, "no signature"),
    ({"signature": {"alg": "sha256", "value": "x"}}, "unknown signature algorithm"),
    ({"signature": {"alg": ev.SIG_ALG}}, "no signature"),
])
def test_a_missing_or_wrong_shape_signature_fails_closed(doc, why):
    ok, message = ev.verify_signature(doc, KEY)
    assert not ok and why in message


def test_the_wrong_key_and_the_empty_key_both_fail():
    signed = ev.sign({"commit": COMMIT}, KEY)
    assert not ev.verify_signature(signed, b"another-key")[0]
    assert not ev.verify_signature(signed, b"")[0]
    with pytest.raises(ValueError):
        ev.sign({"commit": COMMIT}, b"")


# ---------------------------------------------------------------- junit

def _suite(tmp_path, body, tests=2, failures=0, errors=0, skipped=0, wrap=False):
    inner = (f'<testsuite tests="{tests}" failures="{failures}" errors="{errors}" skipped="{skipped}">{body}</testsuite>')
    xml = f"<testsuites>{inner}</testsuites>" if wrap else inner
    p = tmp_path / "junit.xml"
    p.write_text(xml)
    return p


def test_parse_junit_reads_counts_and_sorted_ids_on_a_bare_suite(tmp_path):
    p = _suite(tmp_path, '<testcase classname="t.b" name="two"/><testcase classname="t.a" name="one"/>', tests=2, skipped=1)
    got = ev.parse_junit(p)
    assert got["tests"] == 2 and got["skipped"] == 1
    assert got["ids"] == ["t.a::one", "t.b::two"]


def test_parse_junit_reads_a_testsuites_wrapper(tmp_path):
    p = _suite(tmp_path, '<testcase classname="t.a" name="one"/>', tests=1, failures=1, wrap=True)
    got = ev.parse_junit(p)
    assert got["tests"] == 1 and got["failures"] == 1


def test_a_leg_passes_only_with_no_failure_or_error(tmp_path):
    ok = ev.leg_fragment("test:1", COMMIT, _suite(tmp_path, "", tests=3, skipped=1))
    assert ok["result"] == "passed" and ok["junit_sha256"] and ok["ids_sha256"]
    bad = ev.leg_fragment("test:1", COMMIT, _suite(tmp_path, "", tests=3, failures=1))
    assert bad["result"] == "failed"
    err = ev.leg_fragment("test:1", COMMIT, _suite(tmp_path, "", tests=3, errors=1))
    assert err["result"] == "failed"


# ---------------------------------------------------------------- sealing

def _legs(tmp_path, commit=COMMIT):
    return [
        ev.leg_fragment("test:ubuntu-latest:1of2", commit, _suite(tmp_path, "", tests=5)),
        ev.leg_fragment("test:ubuntu-latest:2of2", commit, _suite(tmp_path, "", tests=4, skipped=1)),
    ]


def test_seal_sums_the_totals_and_stores_compact_legs(tmp_path):
    doc = ev.seal(COMMIT, _legs(tmp_path), mandatory=["test:ubuntu-latest:1of2"], generated_at="now")
    assert doc["totals"] == {"tests": 9, "failures": 0, "errors": 0, "skipped": 1}
    assert all("ids" not in leg for leg in doc["legs"])
    assert doc["schema"] == ev.SCHEMA and doc["commit"] == COMMIT


def test_seal_refuses_a_leg_from_another_commit(tmp_path):
    legs = _legs(tmp_path)
    legs[1]["commit"] = OTHER
    with pytest.raises(ValueError):
        ev.seal(COMMIT, legs, mandatory=[], generated_at="now")


# ---------------------------------------------------------------- the checks

def _signed(tmp_path, commit=COMMIT, artifacts=None, version="0.9.0"):
    doc = ev.seal(commit, _legs(tmp_path, commit), mandatory=["test:ubuntu-latest:1of2", "test:ubuntu-latest:2of2"],
                  artifacts=artifacts or {}, version=version, generated_at="now")
    return ev.sign(doc, KEY)


def test_check_commit_is_the_core_guarantee(tmp_path):
    doc = _signed(tmp_path, commit=COMMIT)
    assert ev.check_commit(doc, COMMIT) == []
    problems = ev.check_commit(doc, OTHER)
    assert problems and "never validates this one" in problems[0]


def test_check_mandatory_catches_a_missing_or_failed_leg(tmp_path):
    doc = _signed(tmp_path)
    assert ev.check_mandatory(doc, COMMIT) == []
    doc["legs"][0]["result"] = "failed"
    assert any("did not pass" in p for p in ev.check_mandatory(doc, COMMIT))
    doc["mandatory"].append("test:windows-latest:1of2")
    assert any("missing" in p for p in ev.check_mandatory(doc, COMMIT))


def test_check_artifacts_matches_bytes_to_the_pinned_sha(tmp_path):
    art = tmp_path / "sutra_pro-0.9.0-py3-none-any.whl"
    art.write_bytes(b"the real bytes")
    doc = _signed(tmp_path, artifacts={art.name: ev.sha256_file(art)})
    assert ev.check_artifacts(doc, tmp_path) == []
    art.write_bytes(b"swapped bytes")
    assert any("checksum mismatch" in p for p in ev.check_artifacts(doc, tmp_path))
    art.unlink()
    assert any("is not in" in p for p in ev.check_artifacts(doc, tmp_path))


def test_check_evidence_stops_at_a_bad_signature_before_trusting_fields(tmp_path):
    doc = _signed(tmp_path)
    doc["commit"] = OTHER                                     # breaks both the signature and the commit match
    problems = ev.check_evidence(doc, OTHER, key=KEY)
    assert len(problems) == 1 and "signature" in problems[0], "an unverified document is not trusted field by field"


def test_check_evidence_passes_the_whole_happy_path(tmp_path):
    art = tmp_path / "sutra_pro-0.9.0-py3-none-any.whl"
    art.write_bytes(b"bytes")
    doc = _signed(tmp_path, artifacts={art.name: ev.sha256_file(art)})
    assert ev.check_evidence(doc, COMMIT, key=KEY, artifact_dir=tmp_path) == []


# ---------------------------------------------------------------- the CLI (leg -> seal -> verify)

def test_cli_round_trip_seals_and_verifies(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("SUTRA_EVIDENCE_KEY", "cli-key")
    junit = _suite(tmp_path, '<testcase classname="t.a" name="one"/>', tests=1)
    legs = tmp_path / "legs"
    assert ev.main(["leg", "--out", str(legs), "--leg", "test:ubuntu-latest:1of1", "--commit", COMMIT, "--junit", str(junit)]) == 0
    art = tmp_path / "sutra_pro-0.9.0-py3-none-any.whl"
    art.write_bytes(b"content")
    out = tmp_path / "evidence.json"
    assert ev.main(["seal", "--out", str(out), "--commit", COMMIT, "--legs", str(legs),
                    "--mandatory", "test:ubuntu-latest:1of1", "--artifact", str(art), "--version", "0.9.0"]) == 0
    assert ev.main(["verify", "--evidence", str(out), "--commit", COMMIT, "--artifact-dir", str(tmp_path)]) == 0
    # a different candidate commit is refused
    assert ev.main(["verify", "--evidence", str(out), "--commit", OTHER, "--artifact-dir", str(tmp_path)]) == 1


def test_cli_seal_refuses_an_empty_key(tmp_path, monkeypatch):
    monkeypatch.setenv("SUTRA_EVIDENCE_KEY", "")
    junit = _suite(tmp_path, "", tests=1)
    legs = tmp_path / "legs"
    ev.main(["leg", "--out", str(legs), "--leg", "t", "--commit", COMMIT, "--junit", str(junit)])
    assert ev.main(["seal", "--out", str(tmp_path / "e.json"), "--commit", COMMIT, "--legs", str(legs), "--mandatory", "t"]) == 1


# ---------------------------------------------------------------- hardening (pre-merge review)

@pytest.mark.parametrize("name", ["../sutra_pro-0.9.0-py3-none-any.whl", "sub/x.whl", "..\\x.whl", "..", ".", "", "a\x00b.whl"])
def test_an_artifact_name_that_is_not_a_plain_file_name_is_refused(tmp_path, name):
    assert not ev.plain_name(name)
    with pytest.raises(ValueError):
        ev.seal(COMMIT, _legs(tmp_path), mandatory=["test:ubuntu-latest:1of2"], artifacts={name: "0" * 64}, generated_at="now")
    doc = ev.sign({"schema": ev.SCHEMA, "commit": COMMIT, "artifacts": {name: "0" * 64}}, KEY)
    assert any("not a plain file name" in p for p in ev.check_artifacts(doc, tmp_path))


def test_evidence_that_names_no_mandatory_leg_or_records_no_test_validates_nothing(tmp_path):
    empty = ev.sign(ev.seal(COMMIT, _legs(tmp_path), mandatory=[], generated_at="now"), KEY)
    assert any("no mandatory leg" in p for p in ev.check_evidence(empty, COMMIT, key=KEY))
    zero = ev.leg_fragment("test:ubuntu-latest:1of1", COMMIT, _suite(tmp_path, "", tests=0))
    doc = ev.sign(ev.seal(COMMIT, [zero], mandatory=[zero["id"]], generated_at="now"), KEY)
    assert any("no test at all" in p for p in ev.check_evidence(doc, COMMIT, key=KEY))


def test_the_cli_no_longer_takes_all_as_the_mandatory_list(tmp_path, monkeypatch):
    """'all' meant 'whatever fragments arrived', so a missing leg shrank the list. Now 'all' is just a leg name nobody has."""
    monkeypatch.setenv("SUTRA_EVIDENCE_KEY", "cli-key")
    legs = tmp_path / "legs"
    ev.main(["leg", "--out", str(legs), "--leg", "test:a:1of1", "--commit", COMMIT, "--junit", str(_suite(tmp_path, "", tests=1))])
    out = tmp_path / "e.json"
    assert ev.main(["seal", "--out", str(out), "--commit", COMMIT, "--legs", str(legs), "--mandatory", "all"]) == 0
    assert ev.main(["verify", "--evidence", str(out), "--commit", COMMIT]) == 1, "the leg 'all' is missing, so verify fails"
