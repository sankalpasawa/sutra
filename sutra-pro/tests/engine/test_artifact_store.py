"""P56 (D472): artifact_store keeps every passed workflow output in the shared library, by version, and never a secret.
Made-up data only; no network, no model."""
import json

import pytest

from sutra_app.engine import artifact_store as S


def lib(tmp_path):
    return str(tmp_path / "lib")


def test_p56_store_slug():
    assert S.slug("pulse_app", "triage_rules.md") == "pulse-app--triage-rules-md"
    assert S.slug("pulse_app", "pulse_app/docs/Design.md") == "pulse-app--docs-design-md"      # the product folder is not repeated


def test_p56_store_versions(tmp_path):
    f = tmp_path / "triage_rules.md"
    f.write_text("# Rules\n", encoding="utf-8")
    a = S.store(lib(tmp_path), str(f), "pulse_app", "pulse_app/triage_rules.md", {"workflow": "W-4"})
    b = S.store(lib(tmp_path), str(f), "pulse_app", "pulse_app/triage_rules.md", {"workflow": "W-4"})
    f.write_text("# Rules\nmore\n", encoding="utf-8")
    c = S.store(lib(tmp_path), str(f), "pulse_app", "pulse_app/triage_rules.md", {"workflow": "W-16"})
    assert (a["slug"], a["version"], a["created"], b["created"], b["version"], c["version"]) == (
        "pulse-app--triage-rules-md", 1, True, False, 1, 2)
    listed = S.listing(lib(tmp_path))
    assert [x["slug"] for x in listed] == ["pulse-app--triage-rules-md"]
    assert [(v["version"], v["workflow"]) for v in listed[0]["versions"]] == [(1, "W-4"), (2, "W-16")]
    item = S.item(lib(tmp_path), "pulse-app--triage-rules-md", 2)
    assert item["text"] == "# Rules\nmore\n" and item["meta"]["workflow"] == "W-16" and item["meta"]["file"] == "triage_rules.md"


@pytest.mark.parametrize("name,text", [(".env", "A=1"), (".env.local", "A=1"), ("svc.key", "x"), ("cert.pem", "x"), ("id.p12", "x"),
                                       ("credentials.json", "{}"), ("slack_token.txt", "x"),
                                       ("notes.md", "api_key = sk-abc123def456ghi789")])
def test_p56_store_skips_secrets(tmp_path, name, text):
    f = tmp_path / name
    f.write_text(text, encoding="utf-8")
    assert S.store(lib(tmp_path), str(f), "app", "app/" + name, {}) == {"skipped": "secret"}
    assert S.listing(lib(tmp_path)) == []


def test_p56_store_never_fails_the_run(tmp_path, monkeypatch):
    f = tmp_path / "a.md"
    f.write_text("x", encoding="utf-8")

    def busy(path):
        raise S.LibraryBusy("busy")
    monkeypatch.setattr(S, "_lock", busy)
    assert S.store(lib(tmp_path), str(f), "app", "app/a.md", {}) == {"skipped": "busy"}
    monkeypatch.undo()
    assert S.store(str(tmp_path / "missing" / "\0bad"), str(f), "app", "app/a.md", {})["skipped"].startswith("error: ")
    assert S.store(lib(tmp_path), str(tmp_path / "gone.md"), "app", "app/gone.md", {})["skipped"].startswith("error: ")


def test_p56_store_big_file_is_meta_only(tmp_path):
    f = tmp_path / "big.json"
    f.write_bytes(b"0" * (S.MAX_BYTES + 1))
    r = S.store(lib(tmp_path), str(f), "app", "app/big.json", {})
    item = S.item(lib(tmp_path), r["slug"], 1)
    assert item["text"] is None and item["meta"]["size"] == S.MAX_BYTES + 1 and item["meta"]["content"] is False


def test_p56_item_refuses_paths(tmp_path):
    f = tmp_path / "a.md"
    f.write_text("x", encoding="utf-8")
    S.store(lib(tmp_path), str(f), "app", "app/a.md", {})
    for bad in ("../x", "a/b", "", "APP--A-MD"):
        assert S.item(lib(tmp_path), bad, 1) is None
    assert S.item(lib(tmp_path), "app--a-md", 9) is None
    index = json.loads((tmp_path / "lib" / "index.json").read_text(encoding="utf-8"))
    assert index["artifacts"][0]["slug"] == "app--a-md" and "templates" not in index      # D785: no template list is started


def test_p56_fix_each_run_is_its_own_artifact(tmp_path):
    f = tmp_path / "prd.md"
    f.write_text("# A\n", encoding="utf-8")
    a = S.store(lib(tmp_path), str(f), "documents", "documents/prd.md", {"run": "j2-20261202-100000-aaaa"})
    f.write_text("# B\n", encoding="utf-8")
    b = S.store(lib(tmp_path), str(f), "documents", "documents/prd.md", {"run": "j2-20261202-110000-bbbb"})
    assert a["slug"] != b["slug"] and (a["version"], b["version"]) == (1, 1)


def test_p56_fix_a_practice_run_is_marked(tmp_path):
    f = tmp_path / "a.md"
    f.write_text("x", encoding="utf-8")
    r = S.store(lib(tmp_path), str(f), "app", "app/a.md", {"run": "r1", "mock": True})
    assert S.listing(lib(tmp_path))[0]["versions"][0]["mock"] is True and S.item(lib(tmp_path), r["slug"], 1)["meta"]["mock"] is True


@pytest.mark.parametrize("name,data", [("store.pfx", b"x"), ("keys.jks", b"x"), ("id_rsa", b"x"), (".npmrc", b"x"), (".netrc", b"x"),
                                       ("secrets.yaml", b"x"), ("blob.bin", b"\xff\xfe\x00k\x00e\x00y")])
def test_p56_fix_more_secrets_and_binaries_are_not_copied(tmp_path, name, data):
    f = tmp_path / name
    f.write_bytes(data)
    r = S.store(lib(tmp_path), str(f), "app", "app/" + name, {"run": "r1"})
    assert r.get("skipped") == "secret" or S.item(lib(tmp_path), r["slug"], 1)["meta"]["content"] is False
