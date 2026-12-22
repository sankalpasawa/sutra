"""The Library's provenance (`vault/library.py`, `GET /api/vault/library`): a skill is listed only when the server can prove an agent made it. The lists (tree,
search, library) leave the practice packs out while the notes stay readable and linkable by path; the library and the search page, and every refusal is the app's
envelope. D785: the template library went, its read side too: the tests of template classification, the seed library and template cards were retired."""
import os
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from orchestrator.test_projects_adopt import BASE, make_app
from orchestrator.vault_rig import NOW, add_task, make_run, seed_org, set_team_pack

from sutra_app.orchestrator.errors import AppError
from sutra_app.orchestrator.vault import library as LIB
from sutra_app.orchestrator.vault.model import Corpus, Note

RUN = "j2-20261201-100000-1"


@pytest.fixture
def lib(tmp_path, monkeypatch):
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude"))          # the real ~/.claude is never looked at
    app, _connector = make_app(tmp_path, vault_v1=True)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        seed_org(services.db, [("web", "Web")])
        add_task(services.db, "t-1", "web", RUN, "Build it", created_at=NOW)
        assert client.get("/api/vault/tree").status_code == 200                                   # the first request makes the service; then every request derives afresh
        app.state.vault.cache_ttl = -1.0      # below zero, not zero: Windows' monotonic clock ticks every ~16 ms, so two requests in one tick read 0 s apart
        yield client, services.settings.data_dir, tmp_path


def get(client, url):
    return client.get(url)


def body(response):
    assert response.status_code == 200, response.text
    return response.json()


def refused(response, code="validation"):
    assert response.status_code == 422, response.text
    error = response.json()["error"]
    assert error["code"] == code and isinstance(error["message"], str) and set(response.json()) == {"error"}
    return error


# ---- a: the packs are not skills ---------------------------------------------------------------------------------------------------------------
def test_the_two_packaged_practice_packs_are_no_skills_but_stay_in_the_corpus(lib):
    client, _data, _ = lib
    answer = body(get(client, "/api/vault/library?kind=skill"))
    assert answer == {"kind": "skill", "items": [], "total": 0, "offset": 0, "limit": 24, "counts": {"agent": 0, "unverified": 0}}
    packs = client.app.state.vault.corpus().skills
    assert sorted(n.id for n in packs) == ["library/skills/money-movement.md", "library/skills/product-build.md"] and {n.origin for n in packs} == {"pack"}, "not vacuous: they exist"
    assert "never enforces" in body(get(client, "/api/vault/doc?path=library/skills/money-movement.md"))["content"], "and still open by path"


# ---- b: a skill an agent wrote, as data the pure function is given -----------------------------------------------------------------------------
def test_a_skill_carries_at_most_twelve_rules_and_the_whole_count():
    lines = [SimpleNamespace(function="build" if i % 2 else "ship", tag="always", text=f"rule {i}") for i in range(14)]
    corpus = Corpus(skills=[Note(id="library/skills/made-by-an-agent.md", kind="skill", title="Made by an agent", origin="agent", made_by={"run": "j2-x"}, handle=SimpleNamespace(lines=lines))])
    page = LIB.library_page(corpus, "skill")
    item = page["items"][0]
    assert page["total"] == 1 and page["counts"]["agent"] == 1 and item["origin"] == "agent" and item["made_by"] == {"run": "j2-x"}
    assert len(item["rules"]) == 12 and item["rule_count"] == 14 and item["rules"][11] == {"function": "build", "tag": "always", "text": "rule 11"} and item["functions"] == ["build", "ship"]
    assert LIB.library_page(corpus, "skill", q="rule 13")["total"] == 1, "a skill is found by the text of its rules, even past the twelfth"


def test_a_skill_item_carries_its_version_and_none_when_it_has_none():
    lines = [SimpleNamespace(function="pay", tag="always", text="rule")]
    skills = [Note(id=f"library/skills/{name}.md", kind="skill", title=name, origin="agent", made_by={"run": "j2-x"}, version=version, handle=SimpleNamespace(lines=lines))
              for name, version in (("versioned", 2), ("plain", None))]
    items = {i["title"]: i for i in LIB.library_page(Corpus(skills=skills), "skill")["items"]}
    assert items["versioned"]["version"] == 2 and items["plain"]["version"] is None and items["versioned"]["functions"] == ["pay"]


# ---- c: the classification of templates (retired) --------------------------------------------------------------------------------------------------------
# D785: test_each_version_is_classified_by_the_seed_by_its_stamp_by_mock_and_by_who_made_it retired: template versions are no longer classified (no seed, no built-in)


# ---- c2: the shipped seed library (retired) ---------------------------------------------------------------------------------
# D785: test_the_shipped_seed_library_is_built_in_examples_and_mock_demos_and_nothing_an_agent_made retired: the seed template library and its built-in examples are gone


# ---- d: pages are slices of one ordered list ---------------------------------------------------------------------------------------------------
def test_pages_are_slices_of_the_one_ordered_list_with_no_repeat_and_no_gap():
    # D785: was over the seed's templates; now over skills an agent made (one unproven skill is counted, never listed)
    lines = [SimpleNamespace(function="build", tag="always", text="rule")]
    skills = [Note(id=f"library/workflow-skills/s{i}.md", kind="skill", title=f"Skill {name}", origin="agent", made_by={"run": "j2-x"}, handle=SimpleNamespace(lines=lines))
              for i, name in enumerate(("delta", "alpha", "echo", "charlie", "bravo", "golf", "foxtrot"))]
    skills.append(Note(id="library/workflow-skills/nobody.md", kind="skill", title="Skill nobody", origin="unverified", handle=SimpleNamespace(lines=lines)))
    corpus = Corpus(skills=skills)
    full = LIB.library_page(corpus, "skill", q="skill", limit=100)
    paths = [i["path"] for i in full["items"]]
    assert full["total"] == len(paths) == 7 and len(set(paths)) == len(paths) and full["counts"] == {"agent": 7, "unverified": 1}
    assert [i["title"] for i in full["items"]] == sorted(i["title"] for i in full["items"]), "ordered by title"
    window = LIB.library_page(corpus, "skill", q="skill", offset=1, limit=2)
    assert [i["path"] for i in window["items"]] == paths[1:3] and window["total"] == full["total"] and (window["offset"], window["limit"]) == (1, 2)
    walked: list[str] = []
    for offset in range(0, full["total"], 2):
        walked += [i["path"] for i in LIB.library_page(corpus, "skill", q="skill", offset=offset, limit=2)["items"]]
    assert walked == paths, "the pages put together are the list"
    assert LIB.library_page(corpus, "skill", q="skill", offset=full["total"], limit=2)["items"] == []
    assert LIB.library_page(corpus, "skill", q="ZZZZ")["total"] == 0


# ---- e: refusals ---------------------------------------------------------------------------------------------------------------------------------
def test_a_bad_limit_or_kind_is_the_apps_422_never_ignored(lib):
    # D785: was test_a_bad_limit_origin_or_kind_is_the_apps_422_never_ignored; `origin` narrowed templates only and went with them, and `kind=template` is now refused
    client, _data, _ = lib
    refused(get(client, "/api/vault/library?kind=skill&limit=101"))
    refused(get(client, "/api/vault/library?kind=skill&limit=0"))
    refused(get(client, "/api/vault/library?kind=skill&offset=-1"))
    refused(get(client, "/api/vault/library?kind=skill&offset=100001"))
    refused(get(client, "/api/vault/library?kind=widget"))
    refused(get(client, "/api/vault/library?kind=template"))
    with pytest.raises(AppError) as err:
        client.app.state.vault.library("template")
    assert err.value.code == "validation", "the service refuses it too, not only the route"
    assert body(get(client, "/api/vault/library?kind=skill&limit=100"))["total"] == 0, "and a real kind still works"
    assert body(get(client, "/api/vault/library"))["limit"] == 24 and body(get(client, "/api/vault/library"))["kind"] == "skill", "the defaults"


# ---- f, g, h: the lists leave the unproven out; the notes stay -----------------------------------------------------------------------------------
def test_the_tree_and_the_search_list_only_what_an_agent_made_and_everything_still_opens_by_path(lib):
    # D785: the template part went (no template is a note); the practice packs are still hidden from the lists and still open by path
    client, data, _ = lib
    make_run(data, "web", RUN, {"pages.md": "# Pages\n\nSee [[money-movement]].\n"})
    tree = body(get(client, "/api/vault/tree"))
    assert tree["library"] == {"skills": []}, "a practice pack is not something an agent made"
    assert not [d for d in body(get(client, "/api/vault/search?q=money"))["documents"] if d["path"].startswith("library/skills/")]
    for path in ("library/skills/money-movement.md", "library/skills/product-build.md"):
        assert body(get(client, f"/api/vault/doc?path={path}"))["path"] == path, path
    links = body(get(client, f"/api/vault/links?path=departments/web/runs/{RUN}/pages.md"))["outgoing"]
    assert {(o["target"], o["resolved"]) for o in links if o["kind"] == "wikilink"} == {("library/skills/money-movement.md", True)}, "a [[name]] still resolves to a hidden note"
    assert body(get(client, "/api/vault/resolve?ref=money-movement"))["target"] == {"type": "doc", "path": "library/skills/money-movement.md"}


# ---- i: search paging ----------------------------------------------------------------------------------------------------------------------------
def test_search_is_paged_with_the_whole_count_on_every_page_and_truncated_while_more_follow(lib):
    client, data, _ = lib
    base = int(time.time())
    make_run(data, "web", RUN, {f"report-{i:02d}.md": f"# Report {i:02d}\n" for i in range(45)})
    for i in range(45):
        stamp = base - 1000 + i
        os.utime(data / "departments" / "web" / "runs" / RUN / f"report-{i:02d}.md", (stamp, stamp))
    everything = body(get(client, "/api/vault/search?q=report&limit=50"))
    ordered = [d["path"] for d in everything["documents"]]
    assert len(ordered) == 45 and everything["counts"]["documents"] == 45 and everything["truncated"] is False
    first = body(get(client, "/api/vault/search?q=report&offset=0&limit=20"))
    second = body(get(client, "/api/vault/search?q=report&offset=20&limit=20"))
    last = body(get(client, "/api/vault/search?q=report&offset=40&limit=20"))
    assert [d["path"] for d in first["documents"]] == ordered[:20] and [d["path"] for d in second["documents"]] == ordered[20:40] and [d["path"] for d in last["documents"]] == ordered[40:]
    assert [p["counts"]["documents"] for p in (first, second, last)] == [45, 45, 45]
    assert (first["truncated"], second["truncated"], last["truncated"]) == (True, True, False)
    assert len(body(get(client, "/api/vault/search?q=report"))["documents"]) == 20, "the default page is twenty"
    assert body(get(client, "/api/vault/search?q=report&offset=45&limit=20"))["documents"] == []
    refused(get(client, "/api/vault/search?q=report&limit=51"))
    refused(get(client, "/api/vault/search?q=report&limit=0"))
    refused(get(client, "/api/vault/search?q=report&offset=-1"))


def test_the_records_of_a_search_are_paged_like_the_documents_and_truncated_says_while_more_of_either_follow(lib):
    client, data, _ = lib
    db = client.app.state.services.db
    for i in range(12):
        add_task(db, f"t-n{i:02d}", "web", f"j2-20261201-1000{i:02d}-{i}", f"needle job {i:02d}", created_at=NOW + i)
        make_run(data, "web", f"j2-20261201-1000{i:02d}-{i}", {})
    whole = body(get(client, "/api/vault/search?q=needle&limit=50"))
    refs = [r["ref"] for r in whole["records"]]
    assert whole["documents"] == [] and whole["counts"] == {"documents": 0, "records": 12} and len(refs) == len(set(refs)) == 12 and whole["truncated"] is False
    pages = [body(get(client, f"/api/vault/search?q=needle&offset={o}&limit=5")) for o in (0, 5, 10)]
    assert [len(p["records"]) for p in pages] == [5, 5, 2] and [p["truncated"] for p in pages] == [True, True, False], "twelve records, five to a page"
    assert [p["counts"] for p in pages] == [{"documents": 0, "records": 12}] * 3
    assert [r["ref"] for p in pages for r in p["records"]] == refs, "the pages put together are the list: none lost, none twice"
    assert body(get(client, "/api/vault/search?q=needle&offset=12&limit=5"))["records"] == []


# ---- the shape of one item -----------------------------------------------------------------------------------------------------------------------
# D785: test_a_template_item_says_what_it_is_who_made_it_and_for_whom retired: a template item is no longer listed


# ---- k: the graph and the links show what the lists show (review 4, 5) ----------------------------------------------------------------------------
def hidden_world(client, data):
    """A team that follows a practice pack, and a run whose pages document (a `website` row) links that pack by name. D785: the seed library, the template an agent
    made and the generic a section followed went with the template library."""
    make_run(data, "web", RUN, {"pages.md": "# Pages\n\nSee [[product-build]].\n"}, artifacts=[{"file": "pages.md", "type": "website", "kind": "type"}])
    set_team_pack(client.app.state.services.db, "web", "product-build")
    return f"departments/web/runs/{RUN}/pages.md"


def test_the_global_graph_draws_only_the_notes_the_tree_the_search_and_the_library_show(lib):
    client, data, _ = lib
    page = hidden_world(client, data)
    corpus = client.app.state.vault.corpus()
    hidden = {n.id for n in corpus.notes.values() if n.origin == "pack"}
    assert hidden == {"library/skills/money-movement.md", "library/skills/product-build.md"}, "not vacuous: the two packs"
    assert any(r.relation == "followed" for r in corpus.relations), "not vacuous: the page follows the team's pack"
    graph = body(get(client, "/api/vault/graph?scope=global"))
    drawn = {n["id"] for n in graph["nodes"]}
    assert not drawn & hidden, "no practice pack"
    assert not {i for i in drawn if i.startswith("library/")}, "no library note an agent did not make"
    assert page in drawn and all(e["source"] in drawn and e["target"] in drawn for e in graph["edges"]), "and no edge reaches a note that is not drawn"
    assert not [e for e in graph["edges"] if e["relation"] in ("followed",)]


def test_the_local_graph_of_a_note_draws_no_hidden_neighbour_and_a_hidden_note_has_no_graph(lib):
    client, data, _ = lib
    page = hidden_world(client, data)
    local = body(get(client, f"/api/vault/graph?scope=local&path={page}&depth=3"))
    assert {n["id"] for n in local["nodes"]} == {page, f"run:web/{RUN}"} and {(e["source"], e["target"], e["relation"]) for e in local["edges"]} == {(page, f"run:web/{RUN}", "produced_by")}
    for path in ("library/skills/product-build.md", "library/skills/money-movement.md"):
        assert body(get(client, f"/api/vault/doc?path={path}"))["path"] == path, "still readable by path"
        empty = body(get(client, f"/api/vault/graph?scope=local&path={path}&depth=3"))
        assert (empty["center"], empty["nodes"], empty["edges"], empty["truncated"]) == (path, [], [], False), path


def test_links_list_no_typed_relation_to_a_hidden_note_and_keep_the_wikilink_somebody_wrote(lib):
    client, data, _ = lib
    page = hidden_world(client, data)
    outgoing = body(get(client, f"/api/vault/links?path={page}"))["outgoing"]
    assert sorted((o["relation"], o["target"]) for o in outgoing) == [("produced_by", f"run:web/{RUN}"), ("wikilink", "library/skills/product-build.md")], "no `followed` pack"
    into_pack = body(get(client, "/api/vault/links?path=library/skills/product-build.md"))
    assert sorted((b["source"], b["relation"]) for b in into_pack["backlinks"]) == [(page, "followed"), (page, "wikilink")], "what points at the pack from a visible note is listed"
    assert into_pack["counts"] == {"outgoing": 0, "backlinks": 2}


# ---- c2: `starter` needs the seed's key AND its sha (D538, retired) -----------------------------------------------------------------------------------------
# D785: test_classify_version_starter_needs_the_seed_key_and_the_seed_sha retired: template versions are no longer classified


# D785: test_a_stampless_version_of_a_mock_seed_row_is_not_called_mock_either retired: template versions are no longer classified


# ---- l: a built-in example names no maker (review 6) ----------------------------------------------------------------------------------------------
# D785: test_a_built_in_example_has_no_maker_and_an_agents_template_names_its_run retired: no template is listed, built in or made


# ---- i: the body of a built-in example names no maker --------------------------------------------------------------------------------------------
# D785: test_the_body_of_a_built_in_example_names_no_maker_and_an_agents_template_keeps_its_run_line retired: a template is no note


# D785: test_render_template_drops_the_maker_line_for_a_starter_only retired: render_template went


# ---- j: the cost is paid once per derived state ------------------------------------------------------------------------------------------------
# D785: test_two_thousand_versions_read_their_meta_once_per_derived_state retired: template versions are no longer read


# ---- l: a card says how many fields a template has, what it extends and how many runs reused it (LIB-8, LIB-10) -----------------------------------------


# D785: test_a_template_item_carries_its_field_count_and_the_exact_id_it_extends retired: a template item is no longer listed


# D785: test_field_count_and_extends_read_a_record_that_is_not_what_it_should_be retired: field_count and extends_of went


# D785: test_an_item_says_how_many_runs_used_it_counting_a_run_once_and_never_its_maker retired: template reuse counts went (a workflow skill's `reused` is tested in test_vault_workflow_skills.py)


# D785: test_a_built_in_example_counts_no_run_of_the_machine_that_shipped_it retired: no built-in example is listed


# D785: test_reuse_counts_reads_runs_not_documents_and_not_lineage retired: reuse_counts went


# D785: test_the_reuse_count_is_derived_once_per_build_not_per_page retired: reuse_counts went
