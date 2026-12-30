"""D805: the Library lists one card per template (not per version), and `GET /api/vault/template` serves one template whole for its detail page: fields
(nested), rules (generic and own), versions with what each changed, and every run that used it with the decision's action and reason, the workflow's
name, output file names and whether it passed its checks. Every business, field, run and file below is made up."""
import json

from orchestrator.test_vault_library import RUN, body, lib  # noqa: F401  (lib is a fixture)
from orchestrator.vault_rig import make_library_version, make_run

NAME = "Test Pulse · Research R-1 Test mail read access"
FAMILY = "library/goal/work/test-pulse-r1"
ROWS = [{"name": "rows", "type": "list[Row]", "required": True, "description": "one row a sender"}]
ROW_OBJ = {"name": "Row", "fields": [{"name": "sender", "type": "string", "required": True, "description": "who sent it"},
                                     {"name": "kind", "type": "string", "required": False, "description": "what it is", "enum": ["note", "bill"]}]}


def _version(data, n, *, extra=(), used_by=(), rules=()):
    vdir = make_library_version(data, "goal", "work", "test-pulse-r1", n, name=NAME, section="Work", extends="goal/work@generic/1",
                                fields=ROWS + [{"name": x, "type": "string", "required": False, "description": f"the {x}"} for x in extra],
                                made_by={"run": f"j2-2026121{n}-090000-made", "workflow": "W-6", "date": f"2026-12-1{n} 09:00:00"})
    spec = json.loads((vdir / "spec.json").read_text())
    (vdir / "spec.json").write_text(json.dumps({**spec, "objects": [ROW_OBJ], "rules": list(rules)}))
    meta = json.loads((vdir / "meta.json").read_text())
    (vdir / "meta.json").write_text(json.dumps({**meta, "used_by": list(used_by)}))
    return vdir


def _world(data):
    _version(data, 1)
    _version(data, 2, extra=["thread_count"], rules=[{"rule": "not_empty", "name": "rows are given", "path": "rows"}])
    _version(data, 3, extra=["thread_count", "sender_count"], rules=[{"rule": "not_empty", "name": "rows are given", "path": "rows"}],
             used_by=[{"run": RUN, "workflow": "W-6", "atom": "W-6.a1", "action": "reused"}])
    make_run(data, "web", RUN, files={"out/digest.py": "print('made up')\n",
                                      "workflows.json": json.dumps([{"id": "W-6", "name": "Read the test mail", "status": "done",
                                                                     "outputs": ["digest.py", "gone.md"], "checks_failed": []}])},
             templates=[{"workflow": "W-6", "template": NAME, "version": 3, "action": "reused", "t": "2026-12-01T10:05:00",
                         "reason": "no new fields or rules: the made-up extend adds nothing", "too_few_facts": {"facts": 2, "least": 3}}])


def test_the_grid_lists_one_card_per_template_with_its_versions_and_counts_cards(lib):  # noqa: F811
    client, data, _ = lib
    _world(data)
    answer = body(client.get("/api/vault/library?kind=template&origin=agent"))
    assert answer["total"] == 1 and answer["counts"]["agent"] == 1, "three versions, one template"
    card = answer["items"][0]
    assert card["name"] == "v3" and card["title"] == NAME and card["version"] == 3 and card["family"] == FAMILY
    assert card["version_count"] == 3 and [v["version"] for v in card["versions"]] == [3, 2, 1]
    assert card["used_runs"] == 1 and card["last_used"] == "2026-12-01"


def test_the_detail_says_what_the_template_is(lib):  # noqa: F811
    client, data, _ = lib
    _world(data)
    got = body(client.get(f"/api/vault/template?entry={NAME}"))
    assert got["schema"] == "template-detail/1" and got["version"] == 3 and got["latest"] == 3 and got["kind"] == "specialised" and got["origin"] == "agent"
    assert got["built_on"]["id"] == "goal/work@generic/1" and got["built_on"]["name"] == "Goal/1 · Work"
    assert [(f["name"], f["depth"]) for f in got["fields"]] == [("rows", 0), ("sender", 1), ("kind", 1), ("thread_count", 0), ("sender_count", 0)]
    kind = next(f for f in got["fields"] if f["name"] == "kind")
    assert kind["allowed"] == ["note", "bill"] and kind["required"] is False
    froms = {r["text"]: r["from"] for r in got["rules"]}
    assert froms["rows are given"] == "this template" and froms["the output says what it is for"] == "generic", froms
    assert got["maker"] == {"run": "j2-20261213-090000-made", "workflow": "W-6", "date": "2026-12-13 09:00:00", "team": None}
    assert got["summary"] == {"fields": 3, "rules": len(got["rules"]), "uses": 1, "runs": 1, "last_used": "2026-12-01"}


def test_the_detail_lists_every_use_with_action_reason_outputs_and_checks(lib):  # noqa: F811
    client, data, _ = lib
    _world(data)
    use = body(client.get(f"/api/vault/template?entry={NAME}@3"))["uses"][0]
    assert use == {"run": RUN, "team": "web", "made_here": False, "date": "2026-12-01T10:05:00", "workflow": "W-6", "workflow_name": "Read the test mail", "action": "reused",
                   "reason": "no new fields or rules: the made-up extend adds nothing", "version": 3, "too_few_facts": {"facts": 2, "least": 3},
                   "outputs": [{"name": "digest.py", "exists": True}, {"name": "gone.md", "exists": False}], "checks": "passed"}


def test_versions_say_what_each_changed_and_an_older_version_opens(lib):  # noqa: F811
    client, data, _ = lib
    _world(data)
    got = body(client.get(f"/api/vault/template?entry={NAME}@2"))
    assert got["version"] == 2 and got["latest"] == 3 and [f["name"] for f in got["fields"] if f["depth"] == 0] == ["rows", "thread_count"]
    by = {v["version"]: v["changes"] for v in got["versions"]}
    assert by[1] is None
    assert by[2] == {"fields_added": ["thread_count"], "fields_removed": [], "rules_added": ["rows are given"], "rules_removed": [], "values_changed": []}
    assert by[3] == {"fields_added": ["sender_count"], "fields_removed": [], "rules_added": [], "rules_removed": [], "values_changed": []}
    assert [v["version"] for v in got["versions"]] == [3, 2, 1]
    assert [u["version"] for u in got["uses"]] == [3], "the uses are the template's, whichever version is open; each row says the version it used"


def test_an_unknown_name_or_version_is_a_404(lib):  # noqa: F811
    client, data, _ = lib
    _world(data)
    for entry in ("No such template", f"{NAME}@9"):
        r = client.get(f"/api/vault/template?entry={entry}")
        assert r.status_code == 404 and r.json()["error"]["code"] == "not_found", r.text


def test_a_hidden_version_is_never_served(lib):  # noqa: F811
    client, data, _ = lib
    make_library_version(data, "website", "pages", "nobody", 1, name="Nobody made this", section="Pages", made_by=None)
    assert client.get("/api/vault/template?entry=Nobody made this").status_code == 404


def test_a_built_in_generic_opens_with_its_fields(lib):  # noqa: F811
    client, _, _ = lib
    got = body(client.get("/api/vault/template?entry=GOAL generic template"))
    assert got["kind"] == "generic" and got["origin"] == "base" and got["built_on"] is None and got["maker"] is None
    assert {"purpose", "facts_used"} <= {f["name"] for f in got["fields"]}


def test_a_version_that_only_changed_allowed_values_says_which_fields(lib):  # noqa: F811
    client, data, _ = lib
    _version(data, 1)
    vdir = _version(data, 2)
    spec = json.loads((vdir / "spec.json").read_text())
    spec["objects"] = [{**ROW_OBJ, "fields": [ROW_OBJ["fields"][0], {**ROW_OBJ["fields"][1], "enum": ["note", "bill", "receipt"]}]}]
    (vdir / "spec.json").write_text(json.dumps(spec))
    got = body(client.get(f"/api/vault/template?entry={NAME}@2"))
    assert next(v for v in got["versions"] if v["version"] == 2)["changes"]["values_changed"] == ["Row.kind"]


def test_the_run_that_made_a_version_is_listed_but_not_counted_as_a_use_as_on_the_card(lib):  # noqa: F811
    client, data, _ = lib
    maker = "j2-20261211-090000-made"
    _version(data, 1, used_by=[{"run": maker, "workflow": "W-6", "atom": "W-6.a1", "action": "created"}])
    got = body(client.get(f"/api/vault/template?entry={NAME}"))
    assert [(u["run"], u["made_here"], u["action"]) for u in got["uses"]] == [(maker, True, "created")]
    assert (got["summary"]["uses"], got["summary"]["runs"], got["summary"]["last_used"]) == (0, 0, None)
    card = body(client.get("/api/vault/library?kind=template&origin=agent"))["items"][0]
    assert (card["used_runs"], card["last_used"]) == (0, None), "the card and the page say the same"


def test_a_use_adaptation_chose_says_so_with_the_picks_code_refused_and_the_words_that_let_its_fields_through_d819(lib):  # noqa: F811
    """D819 (P298): the detail page reads the choice from the run's decision; the version's card notes come from its meta."""
    client, data, _ = lib
    vdir = _version(data, 1, used_by=[{"run": RUN, "workflow": "W-6", "atom": "W-6.a1", "action": "reused",
                                      "reason": "Adaptation chose it", "passed": True}])
    meta = json.loads((vdir / "meta.json").read_text())
    (vdir / "meta.json").write_text(json.dumps({**meta, "use_when": "a digest of one test mailbox", "role": "developer"}))
    make_run(data, "web", RUN, files={"workflows.json": json.dumps([{"id": "W-6", "name": "Read the test mail", "status": "done"}])},
             templates=[{"workflow": "W-6", "template": NAME, "version": 1, "action": "reused", "t": "2026-12-01T10:05:00", "rule": "p",
                         "reason": "Adaptation chose it", "chosen_by": "adaptation",
                         "pick_rejected": [{"action": "reuse", "template": "Other@1", "why": "Other@1 was made for Test Other, not Test Pulse"}],
                         "shape_fit": [{"field": "rows", "by": "fact word", "words": ["rows"]},
                                       {"field": "lines", "by": "cited fact", "fact": "Show one line per test mail"},
                                       {"field": "x", "by": "a guess", "fact": "dropped"}]}])
    got = body(client.get(f"/api/vault/template?entry={NAME}@1"))
    assert (got["use_when"], got["role"]) == ("a digest of one test mailbox", "developer")
    use = got["uses"][0]
    assert use["chosen_by"] == "adaptation"
    assert use["pick_rejected"] == [{"template": "Other@1", "why": "Other@1 was made for Test Other, not Test Pulse"}]
    assert use["shape_fit"] == [{"field": "rows", "by": "fact word", "words": ["rows"]},
                                {"field": "lines", "by": "cited fact", "words": [], "fact": "Show one line per test mail"},
                                {"field": "x", "by": "fact word", "words": []}], "a cited fact keeps its words; an unknown way is a fact word"


def test_a_card_says_what_the_template_is_for_and_how_its_uses_went(lib):  # noqa: F811
    client, data, _ = lib
    _world(data)
    use = {"workflow": "W-6", "atom": "W-6.a1", "action": "reused"}
    vdir = _version(data, 4, used_by=[{**use, "run": RUN}, {**use, "run": RUN, "workflow": "W-7"}, {**use, "run": RUN, "workflow": "W-8"}, {**use, "run": "j2-20261214-090000-made"}])
    meta = json.loads((vdir / "meta.json").read_text())
    (vdir / "meta.json").write_text(json.dumps({**meta, "use_when": "a workflow reads mail"}))
    make_run(data, "web", RUN, files={"workflows.json": json.dumps([{"id": "W-6", "status": "done"}, {"id": "W-7", "status": "failed"}, {"id": "W-8", "status": "running"}])})
    card = body(client.get("/api/vault/library?kind=template&origin=agent"))["items"][0]
    assert card["about"] == "a workflow reads mail"
    assert (card["uses"], card["checked"], card["passed"]) == (4, 3, 2), "the one that made it is no use, and the one still going is not counted as checked"
    assert card["made_in"] is None, "its project is not here any more"
    (vdir / "meta.json").write_text(json.dumps({**meta, "made_by": {"run": RUN}}))
    assert body(client.get("/api/vault/library?kind=template&origin=agent"))["items"][0]["made_in"] == "Web"
