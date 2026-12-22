"""D815: the Library lists the workflow templates the engine kept, with their version, their maker and how many other runs used them."""
from pathlib import Path

from orchestrator.test_vault_library import body, get, lib  # noqa: F401
from sutra_app.engine import wf_template_lib as T


def test_a_kept_template_is_listed_and_opens(lib, monkeypatch):  # noqa: F811
    client, data, _ = lib
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", "1")
    monkeypatch.setenv("J2_LIBRARY_DIR", str(Path(data) / "library"))
    t = {"schema": "workflow-template/1", "files": [{"path": "mail/reader.py", "format": "python", "rules": [{"rule": "defines", "names": ["fetch"], "from": "done_test"}]}]}
    for run in ("j2-20261201-100000-1", "j2-20261202-100000-2"):
        assert T.save("Gmail reader", "Read the mailbox", t, {"run": run, "workflow": "W-1"}) == "gmail-reader v1"
    item, = [i for i in body(get(client, "/api/vault/library?kind=template"))["items"] if i["title"] == "gmail-reader"]
    assert (item["path"], item["origin"], item["version"], item["reused"]) == ("library/workflow-templates/gmail-reader.md", "agent", 1, 1)
    assert item["made_by"]["run"] == "j2-20261201-100000-1"
    assert "mail/reader.py" in body(get(client, "/api/vault/doc?path=library/workflow-templates/gmail-reader.md"))["content"]
