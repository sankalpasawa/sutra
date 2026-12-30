"""A workflow template (D861) in the Library: its page shows what its own record holds, and the list says the same about it. Every name, file and run below is made up."""
import json
from pathlib import Path

import pytest
from orchestrator.test_vault_library import RUN, body, lib  # noqa: F401  (lib is a fixture)
from orchestrator.vault_rig import make_run

MAKER = "j2-20261130-090000-made"
AT = 1764752400                       # 2025-12-03 09:00 UTC


def version(n, rules, unchecked=()):
    template = {"schema": "workflow-template/1", "files": [{"path": "mail/reader.py", "format": "python", "rules": rules}, {"path": "mail/README.md", "format": "markdown", "rules": []}],
                "unchecked": [{"from": "approach", "why": why} for why in unchecked]}
    return {"version": n, "template": template, "made_by": {"run": MAKER, "workflow": "W-1"}, "at": AT + n}


def keep(data, name="mail-reader", **over):
    record = {"schema": "workflow-template-library/1", "name": name, "purpose": "No reader of mail", "use_when": "When mail is read.", "version": 2,
              "versions": [version(1, []), version(2, [{"rule": "defines", "names": ["fetch"], "from": "done_test"}], ["Only a person can hear the tone"])],
              "uses": [{"version": 1, "run": MAKER, "workflow": "W-1", "at": AT}, {"version": 2, "run": RUN, "workflow": "W-3", "passed": True, "at": AT + 86400},
                       {"version": 2, "run": "j2-20261201-080000-gone", "workflow": "W-4", "passed": False, "at": AT + 2 * 86400}], **over}
    folder = Path(data) / "library" / "workflow-templates" / name
    folder.mkdir(parents=True)
    (folder / "template.json").write_text(json.dumps(record), encoding="utf-8")
    (folder / f"v{record['version']}.md").write_text(f"# {name}\n", encoding="utf-8")


@pytest.fixture
def client(lib):  # noqa: F811
    got, data, _ = lib
    keep(data)
    make_run(data, "web", RUN, files={"mail/reader.py": "x", "workflows.json": json.dumps([{"id": "W-3", "name": "Read the test mail", "status": "done", "outputs": ["mail/reader.py", "gone.md"]}])})
    return got


def test_the_page_shows_what_it_is_for_what_it_makes_and_what_code_checks(client):
    got = body(client.get("/api/vault/template?entry=mail-reader"))
    assert (got["kind"], got["version"], got["latest"], got["missing"], got["description"], got["use_when"]) == ("workflow", 2, 2, "No reader of mail", None, "When mail is read.")
    assert got["files"] == [{"path": "mail/reader.py", "format": "python"}, {"path": "mail/README.md", "format": "markdown"}]
    rule, = got["rules"]
    assert "fetch" in rule["text"] and rule["fields"] == ["mail/reader.py"]
    assert got["unchecked"] == ["Only a person can hear the tone"]
    assert got["maker"]["run"] == MAKER and got["maker"]["date"].startswith("2025-12-03")


def test_the_page_names_who_used_it_and_how_that_went(client):
    got = body(client.get("/api/vault/template?entry=mail-reader"))
    gone, used, made = got["uses"]
    assert (used["team"], used["workflow_name"], used["checks"], used["made_here"]) == ("web", "Read the test mail", "passed", False)
    assert used["outputs"] == [{"name": "mail/reader.py", "exists": True}, {"name": "gone.md", "exists": False}]
    assert (gone["team"], gone["checks"], gone["outputs"]) == (None, "failed", [])
    assert made["made_here"] is True and made["checks"] == "passed", "a use from before the verdict was kept is one that passed"
    assert (got["summary"]["uses"], got["uses_total"]) == (2, 3)


def test_the_list_and_the_page_say_the_same(client):
    card, = [i for i in body(client.get("/api/vault/library?kind=template"))["items"] if i["title"] == "mail-reader"]
    got = body(client.get("/api/vault/template?entry=mail-reader"))
    assert card["about"] == got["use_when"]
    assert (card["uses"], card["used_runs"], card["checked"], card["passed"]) == (got["summary"]["uses"], got["summary"]["runs"], 2, 1)


@pytest.mark.parametrize("paths, says", [(["a/prices.py", "prices.md", "c.txt", "d.txt", "e.txt"], "prices.py, prices.md and 3 more"), (["a.py", "b.py", "c.py"], "a.py, b.py and c.py"),
                                         (["a.py", "b.py"], "a.py and b.py"), (["a.py"], "a.py"), ([], None)])
def test_without_words_on_when_to_take_it_the_list_says_which_files_it_gives_and_never_the_gap(lib, paths, says):  # noqa: F811
    got, data, _ = lib
    keep(data, "price-table", purpose="No price table.", use_when=None, version=1, versions=[{"version": 1, "template": {"files": [{"path": p} for p in paths]}, "made_by": {"run": MAKER}, "at": AT}])
    card, = [i for i in body(got.get("/api/vault/library?kind=template"))["items"] if i["title"] == "price-table"]
    assert card["about"] == says
    assert body(got.get("/api/vault/template?entry=price-table"))["missing"] == "No price table."


def test_an_earlier_version_opens_and_one_that_never_was_is_a_404(client):
    first = body(client.get("/api/vault/template?entry=mail-reader@1"))
    assert (first["version"], first["latest"], first["rules"], [v["version"] for v in first["versions"]]) == (1, 2, [], [2, 1])
    assert client.get("/api/vault/template?entry=mail-reader@9").status_code == 404


def test_a_damaged_record_shows_what_is_left_of_it(lib):  # noqa: F811
    got, data, _ = lib
    keep(data, "odd", purpose=None, use_when=7, uses="x", versions=[{"version": 1, "template": {"files": ["x", {"path": "a.md"}], "unchecked": 3}, "made_by": {"run": MAKER}, "at": "soon"}], version=1)
    page = body(got.get("/api/vault/template?entry=odd"))
    assert (page["missing"], page["use_when"], page["uses"], page["files"], page["maker"]["date"]) == (None, None, [], [{"path": "a.md", "format": None}], None)


def test_a_template_that_came_with_sutra_says_what_it_is_for(lib):  # noqa: F811
    got, _, _ = lib
    cards = [i for i in body(got.get("/api/vault/library?kind=template&origin=base"))["items"]]
    assert cards and all(c["about"] for c in cards)
    assert body(got.get("/api/vault/template?entry=GOAL generic template"))["description"]
