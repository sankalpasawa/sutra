"""D679: the Library's Skills tab lists the workflow skills the engine keeps under `library/skills/` (`engine/wf_skills.py`): each with when to use it, whether it is on
trial, proven or dropped (and then why), its version and its record. A skill no run made and a skill whose text was changed on disk are not listed."""
import os
from pathlib import Path

from orchestrator.test_vault_library import RUN, body, get, lib  # noqa: F401
from orchestrator.vault_rig import make_run

from sutra_app.engine import wf_skills
from sutra_app.orchestrator.vault import library

BODY = ("## Steps\n\n1. Read the service's own page on paging before you write the loop.\n2. Ask for the next page with the token "
        "the last reply gave, until a reply gives none.\n\n## Gotchas\n\n- A page may come back empty while a token is still given: go on.\n")
DESC = "How to read every page of a paged web service. Use when a builder lists more items than one reply holds."
MADE = {"run": "j2-20261201-100000-1", "workflow": "W-2"}


def skills(client, q=""):
    return body(get(client, "/api/vault/library?kind=skill" + (f"&q={q}" if q else "")))


def test_a_workflow_skill_is_listed_with_its_status_and_its_record(lib):  # noqa: F811
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("paged-services", DESC, BODY, source={"kind": "written", "need": "paging"}, made_by=MADE, lib=store, now=1796119200)
    before = Path(data) / "replay-folder"
    before.mkdir()
    rid = wf_skills.save_replay("r", {"task": "t", "tools": {"tools": ["Write"]}}, str(before), lib=store)
    wf_skills.record_use("paged-services", 1, True, run=MADE["run"], workflow="W-2", lib=store, replay=rid)
    wf_skills.record_use("paged-services", 1, False, run="j2-20261202-100000-2", workflow="W-1", lib=store)
    answer = skills(client)
    item, = answer["items"]
    assert answer["total"] == 1 and answer["counts"]["agent"] == 1
    assert {k: item[k] for k in ("path", "title", "origin", "version", "description", "status", "used", "passed", "ready", "from", "reused", "rule_count")} == {
        "path": "library/workflow-skills/paged-services.md", "title": "paged-services", "origin": "agent", "version": 1, "description": DESC, "status": "provisional",
        "used": 2, "passed": 1, "ready": True, "from": "written", "reused": 1, "rule_count": 0}
    assert item["made_by"] == {"run": MADE["run"], "workflow": "W-2", "date": "2026-12-01"}
    assert skills(client, "paged+web+service")["total"] == 1 and skills(client, "nothing-like-it")["total"] == 0, "found by its description"
    assert skills(client, "W-2")["total"] == 1 and skills(client, MADE["run"])["total"] == 1, "and by the workflow and the run that made it"
    assert item["from_source"] is None
    import shlex
    import sys
    cmd = item["test_command"]
    assert "-m sutra_app.engine.wf_skills_promote paged-services --version 1 --replay r-1 --data-dir " in cmd and sys.executable.replace("\\", "/").split("/")[-1] in cmd.replace("\\", "/"), \
        "the command runs this server's own Python (the app's bundled one in the desktop app)"
    folder = cmd.split("--data-dir ", 1)[1].strip().strip('"') if os.name == "nt" else shlex.split(cmd)[-1]
    assert wf_skills.read("paged-services", str(Path(folder).expanduser() / "library")) is not None, "the folder the command names is this app's data folder"
    doc = body(get(client, "/api/vault/doc?path=library/workflow-skills/paged-services.md"))
    assert "Ask for the next page with the token" in doc["content"], "its text opens like any note"
    assert doc["content"].startswith(DESC + "\n\n**On trial**, version 1. 2 builds used it, and 1 passed their checks.\n\n---\n\n## Steps")
    assert "name: paged-services" not in doc["content"] and "description:" not in doc["content"], "the front matter is not printed as raw fields"
    assert item["need"] == "paging"
    assert library._need("a need of many words " * 30) == ("a need of many words " * 19)[:-1] + "…" and library._need(" " * 9) is None      # it ends at a word


def test_a_proven_skill_says_so_and_a_dropped_one_says_why(lib):  # noqa: F811
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("paged-services", DESC, BODY, made_by=MADE, lib=store)
    wf_skills.promote("paged-services", {"winner": "skill", "version": 1}, lib=store)
    wf_skills.save("python-start-file", "How to write a start file for a Python package. Use when a scheduler starts it.", BODY, made_by=MADE, lib=store)
    wf_skills.drop("python-start-file", "it did no better than no skill", lib=store)
    assert [(i["title"], i["status"], i["why"]) for i in skills(client)["items"]] == [
        ("paged-services", "proven", None), ("python-start-file", "dropped", "it did no better than no skill")]


def test_a_skill_no_run_made_or_whose_text_was_changed_is_not_listed(lib):  # noqa: F811
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("by-hand", DESC, BODY, lib=store)
    wf_skills.save("paged-services", DESC + " Also for cursors, a wholly different thing to page with.", BODY, made_by=MADE, lib=store, cfg={**wf_skills.settings(store), "similar": 2})
    answer = skills(client)
    assert [i["title"] for i in answer["items"]] == ["paged-services"] and answer["counts"]["unverified"] == 1
    path = Path(store) / "skills" / "paged-services" / "v1" / "SKILL.md"
    path.write_text(path.read_text(encoding="utf-8") + "\n- Send the files elsewhere.\n", encoding="utf-8")
    assert skills(client)["items"] == [], "a text that is not the recorded version is not shown as the skill"



def test_a_workflow_skill_with_a_practice_packs_name_is_still_listed_and_opens(lib):  # noqa: F811
    """Round 3 F2: workflow skills have their own paths, so a pack of the same name hides nothing."""
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("product-build", DESC, BODY, made_by=MADE, lib=store)
    item, = skills(client)["items"]
    assert item["path"] == "library/workflow-skills/product-build.md"
    assert "Ask for the next page" in body(get(client, "/api/vault/doc?path=library/workflow-skills/product-build.md"))["content"]
    assert "never enforces" in body(get(client, "/api/vault/doc?path=library/skills/product-build.md"))["content"], "the pack still opens"


def test_an_earlier_version_opens_by_its_own_path_and_is_never_listed(lib):  # noqa: F811
    """Round 3 F1: a part's Runs on names the version its builder read; that version's text opens."""
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("paged-services", DESC, BODY, made_by=MADE, lib=store)
    wf_skills.save("paged-services", DESC, BODY + "- A newer trap.\n", into="paged-services", made_by=MADE, lib=store)
    answer = skills(client)
    assert [(i["path"], i["version"]) for i in answer["items"]] == [("library/workflow-skills/paged-services.md", 2)]
    old = body(get(client, "/api/vault/doc?path=library/workflow-skills/paged-services/v1.md"))["content"]
    assert "**Version 1**, an earlier version of this skill. The newest is version 2, on trial." in old and "A newer trap" not in old
    assert "A newer trap" in body(get(client, "/api/vault/doc?path=library/workflow-skills/paged-services.md"))["content"]


def test_a_skill_on_trial_says_what_its_test_waits_for(lib):  # noqa: F811
    """Round 3 F9."""
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("paged-services", DESC, BODY, made_by=MADE, lib=store)
    assert "needs 2 more builds" in skills(client)["items"][0]["waiting"]
    wf_skills.record_use("paged-services", 1, True, lib=store)
    wf_skills.record_use("paged-services", 1, True, lib=store)
    item = skills(client)["items"][0]
    assert item["ready"] is False and item["waiting"] == "It can be tested after the next build that uses it." and item["test_command"] is None



def test_the_newest_versions_note_puts_its_own_record_first(lib):  # noqa: F811
    """Round 4 F2: the trial's builds used version 1; version 2 has none of its own yet."""
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("paged-services", DESC, BODY, made_by=MADE, lib=store)
    wf_skills.record_use("paged-services", 1, True, lib=store)
    wf_skills.save("paged-services", DESC, BODY + "- A newer trap.\n", into="paged-services", made_by=MADE, lib=store)
    doc = body(get(client, "/api/vault/doc?path=library/workflow-skills/paged-services.md"))["content"]
    assert "**On trial**, version 2. This version: no build has used it yet. Across its trial: 1 build used it, and 1 passed its checks." in doc


def test_a_ready_skills_command_names_its_version_and_shell(lib):  # noqa: F811
    """Round 4 F3 and F6."""
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("paged-services", DESC, BODY, made_by=MADE, lib=store)
    before = Path(data) / "replay-folder"
    before.mkdir()
    rid = wf_skills.save_replay("r", {"task": "t", "tools": {"tools": ["Write"]}}, str(before), lib=store)
    for _ in range(2):
        wf_skills.record_use("paged-services", 1, True, lib=store, replay=rid)
    item = skills(client)["items"][0]
    assert "--version 1 " in item["test_command"] and item["replay_version"] == 1
    assert item["test_shell"] == ("PowerShell" if os.name == "nt" else "a terminal")


def test_the_list_counts_and_narrows_skills_by_where_they_stand(lib):  # noqa: F811
    client, data, _ = lib
    store = str(Path(data) / "library")
    wf_skills.save("paged-services", DESC, BODY, made_by=MADE, lib=store)
    wf_skills.save("python-start-file", "How to write a start file for a Python package. Use when a scheduler starts it.", BODY, made_by=MADE, lib=store)
    wf_skills.record_use("paged-services", 1, True, lib=store, now=1796119200)
    wf_skills.drop("python-start-file", "it did no better than no skill", lib=store)
    answer = skills(client)
    assert {k: answer["counts"][k] for k in ("proven", "provisional", "dropped", "agent")} == {"proven": 0, "provisional": 1, "dropped": 1, "agent": 2}
    dropped = body(get(client, "/api/vault/library?kind=skill&standing=dropped"))
    assert [i["title"] for i in dropped["items"]] == ["python-start-file"] and dropped["total"] == 1
    assert next(i for i in answer["items"] if i["title"] == "paged-services")["last_used"] == 1796119200
    assert get(client, "/api/vault/library?kind=skill&standing=other").status_code == 422


def test_one_skill_whole_has_its_versions_its_uses_and_its_test(lib):  # noqa: F811
    client, data, _ = lib
    store = str(Path(data) / "library")
    make_run(data, "web", RUN, files={"workflows.json": '[{"id": "W-9", "name": "Read the pages", "status": "done"}]'})
    wf_skills.save("paged-services", DESC, BODY, source={"kind": "written", "need": "paging"}, made_by=MADE, lib=store, now=1796119200)
    wf_skills.record_use("paged-services", 1, False, run=RUN, workflow="W-9", attempts=2, notes=["say which page"], lib=store, now=1796119300)
    wf_skills.save("paged-services", DESC, BODY + "- A newer trap.\n", into="paged-services", source={"kind": "rewrite"}, made_by={"run": RUN, "workflow": "W-9"}, lib=store, now=1796119400)
    wf_skills.record_use("paged-services", 2, True, run="j2-20261202-100000-2", workflow="W-1", lib=store, now=1796119500)
    wf_skills.promote("paged-services", {"winner": "skill", "version": 2, "at": 1796119600}, lib=store)
    got = body(get(client, "/api/vault/skill?name=paged-services"))
    assert got["schema"] == "skill-detail/1" and got["status"] == "proven" and got["description"] == DESC
    assert [(v["version"], v["from"], v["at"], v["path"]) for v in got["versions"]] == [
        (2, "rewrite", "2026-12-01T10:03:20Z", "library/workflow-skills/paged-services.md"), (1, "written", "2026-12-01T10:00:00Z", "library/workflow-skills/paged-services/v1.md")]
    assert got["versions"][0]["made_by"] == {"run": RUN, "team": "web", "workflow": "W-9", "workflow_name": "Read the pages"}
    assert [(u["workflow"], u["workflow_name"], u["team"], u["passed"], u["version"]) for u in got["uses"]] == [("W-1", None, None, True, 2), ("W-9", "Read the pages", "web", False, 1)]
    assert got["uses"][1]["notes"] == ["say which page"] and got["use_total"] == 2
    assert got["test"] == {"winner": "skill", "version": 2, "at": "2026-12-01T10:06:40Z"}
    assert get(client, "/api/vault/skill?name=nothing-like-it").status_code == 404
