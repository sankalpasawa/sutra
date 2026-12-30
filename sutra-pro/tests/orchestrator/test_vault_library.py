"""The Library's provenance (`vault/library.py`, `GET /api/vault/library`): an item is listed only when the server can prove an agent made it, or it is built in. The
classification is checked on a synthetic seed (every rule on its own) and on the shipped seed library copied into a data folder (the real numbers); the lists (tree,
search, library) leave the unproven out while the notes stay readable and linkable by path; the library and the search page, and every refusal is the app's envelope."""
import json
import os
import shutil
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from orchestrator.test_projects_adopt import BASE, make_app
from orchestrator.vault_rig import NOW, add_task, make_library_version, make_run, seed_org, set_team_pack

from sutra_app.orchestrator.vault import library as LIB
from sutra_app.orchestrator.vault import render as R
from sutra_app.orchestrator.vault import service as service_module
from sutra_app.orchestrator.vault import sources
from sutra_app.orchestrator.vault.model import Corpus, Note, Relation
from sutra_app.orchestrator.vault.service import VaultService

RUN = "j2-20261201-100000-1"
SHA_A, SHA_B = "a" * 64, "b" * 64
GENERICS = sorted(p.parent.name for p in sources.GENERIC_DIR.glob("*/generic.json"))
REAL_SEED = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "library_d841"      # D841: a cut of the seed library the app shipped (it went); every version of it is in sources.SEED_INDEX
# D591 deleted the document chain (PRD, HLD, LLD, business report, agent PRD, HLD and LLD) from the engine: it ships a generic template for two types now, `design` and `website`
# (it shipped nine). The tests below that counted nine, or "at least five", count these; `website` is the example family of the made-up template versions.
# D782 (P270) adds `goal`, the generic of last resort for an output with no template of its own.
SHIPPED_GENERICS = ["design", "goal", "website"]
STARTERS = sum(any(not v.get("mock") for v in t["versions"]) for t in json.loads((REAL_SEED / "index.json").read_text())["templates"])      # the shipped templates with a version that is not a demo, one card each (D805)


def seed_index(path, rows):
    """A seed `index.json` with one template family per `(slug, version, sha)` row, all `website/pages` (the engine has generic templates for `website` and `design` only since D591)."""
    entries = [{"artifact": "website", "section": "Pages", "section_slug": "pages", "slug": slug, "name": slug, "versions": [{"version": v, "sha": sha}]} for slug, v, sha in rows]
    path.write_text(json.dumps({"schema": "template-library/1", "templates": entries}), encoding="utf-8")
    return path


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


def origins(client, **query):
    """`{title: origin}` of every listed template (one page of 100) and the whole answer."""
    answer = body(get(client, "/api/vault/library?kind=template&limit=100" + "".join(f"&{k}={v}" for k, v in query.items())))
    return {i["title"]: i["origin"] for i in answer["items"]}, answer


def install_seed(data):
    """The library folder of an install that copied the seed before D841 (a cut of it: its website templates and their run template)."""
    shutil.rmtree(data / "library", ignore_errors=True)
    shutil.copytree(REAL_SEED, data / "library")


def synthetic(data, tmp_path, monkeypatch):
    """One version for each rule of the classification, against a seed of four rows, in a library that holds nothing else."""
    shutil.rmtree(data / "library", ignore_errors=True)
    monkeypatch.setattr(sources, "SEED_INDEX", seed_index(tmp_path / "seed.json", [("same", 1, SHA_A), ("moved", 1, SHA_A), ("stampless", 1, SHA_A), ("edited", 1, SHA_A)]))
    make_library_version(data, "website", "pages", "same", 1, name="Same as the seed", section="Pages", sha=SHA_A)
    make_library_version(data, "website", "pages", "moved", 1, name="Same key, other content", section="Pages", sha=SHA_B)
    make_library_version(data, "website", "pages", "stampless", 1, name="Seed key, no stamp", section="Pages", made_by=None)
    make_library_version(data, "website", "pages", "edited", 1, name="Other content, no run", section="Pages", sha=SHA_B, made_by=None)
    make_library_version(data, "website", "pages", "fresh", 1, name="Made here", section="Pages")
    make_library_version(data, "website", "pages", "demo", 1, name="A demo", section="Pages", mock=True)
    make_library_version(data, "website", "pages", "nobody", 1, name="Nobody claims it", section="Pages", made_by=None)


# ---- a: the packs are not skills ---------------------------------------------------------------------------------------------------------------
def test_the_two_packaged_practice_packs_are_no_skills_but_stay_in_the_corpus(lib):
    client, _data, _ = lib
    answer = body(get(client, "/api/vault/library?kind=skill"))
    assert answer == {"kind": "skill", "items": [], "total": 0, "offset": 0, "limit": 24, "counts": {"base": 0, "starter": 0, "agent": 0, "hidden_mock": 0, "unverified": 0, "proven": 0, "provisional": 0, "dropped": 0},
                      "truncated": False}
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


# ---- c: every rule of the classification --------------------------------------------------------------------------------------------------------
def test_each_version_is_classified_by_the_seed_by_its_stamp_by_mock_and_by_who_made_it(lib, monkeypatch):
    client, data, tmp = lib
    synthetic(data, tmp, monkeypatch)
    got, answer = origins(client)
    generics = {f"{a.upper()} generic template": "base" for a in GENERICS}
    assert got == {**generics, "Same as the seed": "starter", "Same key, other content": "agent", "Made here": "agent"}, "a seed key with no stamp and no maker is NOT a built-in example (D538)"
    assert answer["counts"] == {"base": len(GENERICS), "starter": 1, "agent": 2, "hidden_mock": 1, "unverified": 3, "all": len(GENERICS) + 3}, "the demo, the unclaimed, the unstamped and the edited-without-a-run are counted, not listed"
    assert answer["total"] == len(GENERICS) + 3 and GENERICS == SHIPPED_GENERICS, "not vacuous: the engine's generics are the three it ships now (D782 added goal) (this was `len(GENERICS) >= 5` when it shipped nine)"


# ---- c2: the shipped seed library, copied as an install holds it ---------------------------------------------------------------------------------
def test_the_shipped_seed_library_is_built_in_examples_and_mock_demos_and_nothing_an_agent_made(lib):
    client, data, _ = lib
    install_seed(data)
    seed = json.loads((REAL_SEED / "index.json").read_text())["templates"]
    # D805: counted per template, not per version; a template with a demo version and a shipped one counts in both
    starters = sum(1 for t in seed if any(not v.get("mock") for v in t["versions"]))
    demos = sum(1 for t in seed if any(v.get("mock") for v in t["versions"]))
    _got, answer = origins(client)
    assert answer["counts"] == {"base": len(GENERICS), "starter": starters, "agent": 0, "hidden_mock": demos, "unverified": 0, "all": len(GENERICS) + starters}
    assert demos > 0 and starters > 0 and sum(len(t["versions"]) for t in seed) > len(seed), "not vacuous: some templates have more than one version"
    assert answer["total"] == len(GENERICS) + starters
    tree = body(get(client, "/api/vault/tree"))
    assert tree["library"] == {"templates": [], "skills": []}, "a built-in is not something an agent made"


# ---- d: pages are slices of one ordered list ---------------------------------------------------------------------------------------------------
def test_pages_are_slices_of_the_one_ordered_list_with_no_repeat_and_no_gap(lib, monkeypatch):
    client, data, tmp = lib
    install_seed(data)
    base = "/api/vault/library?kind=template&origin=base%2Cstarter&q=website"      # D841: the cut of the seed holds website templates only
    full = body(get(client, base + "&offset=0&limit=100"))
    paths = [i["path"] for i in full["items"]]
    assert full["total"] == len(paths) >= 4 and len(set(paths)) == len(paths)
    assert [i["origin"] for i in full["items"]] == sorted((i["origin"] for i in full["items"]), key=["base", "agent", "starter"].index), "built-ins first, the shipped examples last"
    window = body(get(client, base + "&offset=1&limit=2"))
    assert [i["path"] for i in window["items"]] == paths[1:3] and window["total"] == full["total"] and (window["offset"], window["limit"]) == (1, 2)
    walked: list[str] = []
    for offset in range(0, full["total"], 2):
        walked += [i["path"] for i in body(get(client, base + f"&offset={offset}&limit=2"))["items"]]
    assert walked == paths, "the pages put together are the list"
    assert body(get(client, base + f"&offset={full['total']}&limit=2"))["items"] == []
    assert body(get(client, "/api/vault/library?kind=template&origin=agent"))["total"] == 0 and body(get(client, "/api/vault/library?kind=template&q=ZZZZ"))["total"] == 0


# ---- e: refusals ---------------------------------------------------------------------------------------------------------------------------------
def test_a_bad_limit_origin_or_kind_is_the_apps_422_never_ignored(lib):
    client, _data, _ = lib
    refused(get(client, "/api/vault/library?kind=template&limit=101"))
    refused(get(client, "/api/vault/library?kind=template&limit=0"))
    refused(get(client, "/api/vault/library?kind=template&offset=-1"))
    refused(get(client, "/api/vault/library?kind=template&offset=100001"))
    refused(get(client, "/api/vault/library?kind=widget"))
    assert refused(get(client, "/api/vault/library?kind=template&origin=bogus"))["details"]["violations"][0]["path"] == "origin"
    refused(get(client, "/api/vault/library?kind=template&origin=base%2Cbogus"))
    refused(get(client, "/api/vault/library?kind=template&origin=base%2C"))
    assert body(get(client, "/api/vault/library?kind=template&limit=100&origin=base"))["total"] == len(GENERICS), "and a real token still works"
    assert body(get(client, "/api/vault/library"))["limit"] == 24 and body(get(client, "/api/vault/library"))["kind"] == "template", "the defaults"


# ---- f, g, h: the lists leave the unproven out; the notes stay -----------------------------------------------------------------------------------
def test_the_tree_and_the_search_list_only_what_an_agent_made_and_everything_still_opens_by_path(lib, monkeypatch):
    client, data, tmp = lib
    synthetic(data, tmp, monkeypatch)
    make_library_version(data, "website", "pages", "zebra-a", 1, name="Zebra by an agent", section="Pages")
    make_library_version(data, "website", "pages", "zebra-m", 1, name="Zebra demo", section="Pages", mock=True)
    make_run(data, "web", RUN, {"pages.md": "# Pages\n\nSee [[WEBSITE generic template]] and [[money-movement]].\n"})
    tree = body(get(client, "/api/vault/tree"))
    assert sorted(r["path"] for r in tree["library"]["templates"]) == ["library/website/pages/fresh/v1.md", "library/website/pages/moved/v1.md", "library/website/pages/zebra-a/v1.md"]
    assert {r["origin"] for r in tree["library"]["templates"]} == {"agent"} and tree["library"]["skills"] == []
    found = [d["path"] for d in body(get(client, "/api/vault/search?q=zebra"))["documents"]]
    assert found == ["library/website/pages/zebra-a/v1.md"], "the demo is not a hit"
    assert not [d for d in body(get(client, "/api/vault/search?q=money"))["documents"] if d["path"].startswith("library/skills/")]
    assert not [d for d in body(get(client, "/api/vault/search?q=generic"))["documents"] if d["path"].endswith("generic.md")]
    for path in ("library/website/generic.md", "library/skills/money-movement.md", "library/website/pages/zebra-m/v1.md", "library/website/pages/demo/v1.md"):
        assert body(get(client, f"/api/vault/doc?path={path}"))["path"] == path, path
    links = body(get(client, f"/api/vault/links?path=departments/web/runs/{RUN}/pages.md"))["outgoing"]
    assert {(o["target"], o["resolved"]) for o in links if o["kind"] == "wikilink"} == {("library/website/generic.md", True), ("library/skills/money-movement.md", True)}, "a [[name]] still resolves to a hidden note"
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
    assert [d["mtime"] for d in everything["documents"]] == [base - 1000 + i for i in reversed(range(45))], "each says when it was last written"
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


def test_the_templates_used_last_come_first_then_the_others_in_their_own_order(lib):
    client, data, _ = lib
    for slug, runs in (("never", []), ("long-ago", ["j2-20260301-100000-1", "j2-20260302-100000-1", "j2-20260303-100000-1"]), ("last", ["j2-20260901-090000-1"]), ("before", ["j2-20260901-080000-1"])):
        folder = make_library_version(data, "website", "pages", slug, 1, name=slug.title(), section="Pages")
        meta = json.loads((folder / "meta.json").read_text())
        (folder / "meta.json").write_text(json.dumps({**meta, "used_by": [{"run": r, "workflow": "W-1"} for r in runs]}))
    page = body(get(client, "/api/vault/library?kind=template&limit=100"))["items"]
    assert [i["title"] for i in page[:3]] == ["Last", "Before", "Long-Ago"], "by the time of the last use, also within one day, and never by how often"
    assert [i["origin"] for i in page[3:]] == ["base"] * len(GENERICS) + ["agent"]


# ---- the shape of one item -----------------------------------------------------------------------------------------------------------------------
def test_a_template_item_says_what_it_is_who_made_it_and_for_whom(lib):
    client, data, _ = lib
    vdir = make_library_version(data, "website", "pages", "checkout", 2, name="Checkout pages", section="Pages")
    meta = json.loads((vdir / "meta.json").read_text())
    (vdir / "meta.json").write_text(json.dumps({**meta, "business": {"name": "Corner Shop", "type": "retail"}}))
    item = body(get(client, "/api/vault/library?kind=template&origin=agent"))["items"][0]
    assert item == {"path": "library/website/pages/checkout/v2.md", "title": "Checkout pages", "name": "v2", "kind": "template", "origin": "agent",
                    "made_by": {"run": "j2-made", "workflow": "W-3", "date": "2026-11-03 16:11:11"}, "mtime": item["mtime"], "reused": 0, "artifact": "website", "type_label": None,
                    "section": "Pages", "version": 2, "template_kind": "specialised", "business": "Corner Shop", "fields": 1, "extends": None,
                    "family": "library/website/pages/checkout", "version_count": 1, "used_runs": 0, "last_used": None,
                    "about": "Checkout pages for Pages.", "made_in": None, "uses": 0, "checked": 0, "passed": 0,
                    "versions": [{"version": 2, "path": "library/website/pages/checkout/v2.md", "origin": "agent",
                                  "made_by": {"run": "j2-made", "workflow": "W-3", "date": "2026-11-03 16:11:11"}, "mtime": item["mtime"], "reused": 0}]}
    assert isinstance(item["mtime"], int) and item["type_label"] is None, "D840: no list of types labels a template's artifact"


def test_a_goal_template_is_not_labelled_with_the_charter_records_name(lib):
    """D782's goal generic is named `goal`, as the charter RECORD is (label "Charter"). A template takes the label of a type only, so a goal
    template has none (the page shows `goal`, as it shows `design`). D840: there is no type registry, so no template takes a label from its
    name: the website preset has none either."""
    client, data, _ = lib
    make_library_version(data, "goal", "work", "made-up-report-script", 1, name="Made-up report script", section="Work")
    items = body(get(client, "/api/vault/library?kind=template&limit=100"))["items"]
    labels = {(i["artifact"], i["template_kind"]): i["type_label"] for i in items}
    assert labels[("goal", "generic")] is None and labels[("goal", "specialised")] is None, labels
    assert labels[("website", "generic")] is None, "D840: no registry gives a name a label"
    from sutra_app.engine import j2_types
    assert any(r["name"] == "goal" and r["label"] == "Charter" for r in j2_types.records()), "not vacuous: a record named goal has the label Charter"
    assert "Charter" not in {i["type_label"] for i in items}


# ---- k: the graph and the links show what the lists show (review 4, 5) ----------------------------------------------------------------------------
def hidden_world(client, data):
    """The shipped seed library as an install holds it, one template an agent made (it extends the website generic), a team that follows a practice pack, and a run whose pages
    document (a `website` row) links the generic by name and followed it for its Contact section."""
    install_seed(data)
    made = make_library_version(data, "website", "pages", "made", 1, name="Made by an agent", section="Pages", extends="Website/generic")
    assert made.is_dir()
    make_run(data, "web", RUN, {"pages.md": "# Pages\n\nSee [[WEBSITE generic template]].\n"}, artifacts=[{"file": "pages.md", "type": "website", "kind": "type"}],
             templates=[{"artifact": "website", "section": "Contact", "kind": "generic", "template": "WEBSITE/1 \u00b7 Contact", "version": 1}])
    set_team_pack(client.app.state.services.db, "web", "product-build")
    return f"departments/web/runs/{RUN}/pages.md", "library/website/pages/made/v1.md"


def test_the_global_graph_draws_only_the_notes_the_tree_the_search_and_the_library_show(lib):
    client, data, _ = lib
    page, made = hidden_world(client, data)
    corpus = client.app.state.vault.corpus()
    hidden = {n.id for n in corpus.notes.values() if n.origin in ("mock", "pack", "base", "starter")}
    assert len(hidden) > 15 and "library/skills/product-build.md" in hidden and any(n.mock for n in corpus.templates), "not vacuous: the cut of the seed holds 9 mock demos (D841), built-ins and two packs"
    graph = body(get(client, "/api/vault/graph?scope=global"))
    drawn = {n["id"] for n in graph["nodes"]}
    assert not drawn & hidden, "no mock demo, no built-in template, no practice pack"
    assert {i for i in drawn if i.startswith("library/")} == {made}, "the one template an agent made is drawn"
    assert page in drawn and all(e["source"] in drawn and e["target"] in drawn for e in graph["edges"]), "and no edge reaches a note that is not drawn"
    assert not [e for e in graph["edges"] if e["relation"] in ("followed",)] and (page, "library/website/generic.md", "extends") not in {(e["source"], e["target"], e["relation"]) for e in graph["edges"]}


def test_the_local_graph_of_a_note_draws_no_hidden_neighbour_and_a_hidden_note_has_no_graph(lib):
    client, data, _ = lib
    page, made = hidden_world(client, data)
    local = body(get(client, f"/api/vault/graph?scope=local&path={page}&depth=3"))
    assert {n["id"] for n in local["nodes"]} == {page, f"run:web/{RUN}"} and {(e["source"], e["target"], e["relation"]) for e in local["edges"]} == {(page, f"run:web/{RUN}", "produced_by")}
    own = body(get(client, f"/api/vault/graph?scope=local&path={made}&depth=3"))
    assert {n["id"] for n in own["nodes"]} == {made}, "the agent's template stays alone: its generic and the run that used it are hidden or not linked"
    for path in ("library/skills/product-build.md", "library/website/generic.md", next(n.id for n in client.app.state.vault.corpus().templates if n.mock)):
        assert body(get(client, f"/api/vault/doc?path={path}"))["path"] == path, "still readable by path"
        empty = body(get(client, f"/api/vault/graph?scope=local&path={path}&depth=3"))
        assert (empty["center"], empty["nodes"], empty["edges"], empty["truncated"]) == (path, [], [], False), path


def test_links_list_no_typed_relation_to_a_hidden_note_and_keep_the_wikilink_somebody_wrote(lib):
    client, data, _ = lib
    page, made = hidden_world(client, data)
    outgoing = body(get(client, f"/api/vault/links?path={page}"))["outgoing"]
    assert sorted((o["relation"], o["target"]) for o in outgoing) == [("produced_by", f"run:web/{RUN}"), ("wikilink", "library/website/generic.md")], "no `followed` pack and no `extends` generic"
    assert body(get(client, f"/api/vault/links?path={made}"))["outgoing"] == [], "an agent's template does not list the built-in generic it extends"
    into_generic = body(get(client, "/api/vault/links?path=library/website/generic.md"))
    assert sorted((b["source"], b["relation"]) for b in into_generic["backlinks"]) == sorted([(made, "extends"), (page, "extends"), (page, "wikilink")]), "of what extends the generic, only the visible: the demos and examples are left out"
    assert sum(1 for r in client.app.state.vault.corpus().relations if r.relation == "extends" and r.target == "library/website/generic.md") > 3, "not vacuous: many hidden templates extend it"
    assert into_generic["counts"] == {"outgoing": 0, "backlinks": 3}


# ---- c2: `starter` needs the seed's key AND its sha (D538) -----------------------------------------------------------------------------------------
KEY = ("prd", "problem", "x", 1)
SEED = {KEY: (SHA_A, False)}


@pytest.mark.parametrize(
    ("key", "meta", "expected"),
    [
        (KEY, {"made_by": {"run": "r1"}, "sha": SHA_A}, ("starter", None, False)),                                  # key and sha equal: the shipped example, its seed maker dropped
        (KEY, {"made_by": {"run": "r1"}}, ("agent", {"run": "r1"}, False)),                                         # key equal, NO sha: nothing proves it is the seed's, so its maker decides
        (KEY, {}, ("unverified", None, False)),                                                                    # key equal, no sha, no maker: hidden
        (KEY, {"made_by": {"run": "r1"}, "sha": SHA_B}, ("agent", {"run": "r1"}, False)),                           # key equal, another sha: edited
        (("prd", "problem", "y", 1), {"made_by": {"run": "r1"}}, ("agent", {"run": "r1"}, False)),                  # key differs: an agent's
        (("prd", "problem", "y", 1), {"sha": SHA_A}, ("unverified", None, False)),                                  # key differs, nobody claims it
    ],
)
def test_classify_version_starter_needs_the_seed_key_and_the_seed_sha(key, meta, expected):
    assert LIB.classify_version(key, meta, SEED) == expected


def test_a_stampless_version_of_a_mock_seed_row_is_not_called_mock_either():
    assert LIB.classify_version(KEY, {"made_by": {"run": "r1"}}, {KEY: (SHA_A, True)}) == ("agent", {"run": "r1"}, False)
    assert LIB.classify_version(KEY, {"sha": SHA_A}, {KEY: (SHA_A, True)}) == ("mock", None, True), "the stamped copy of a demo row still is"


# ---- l: a built-in example names no maker (review 6) ----------------------------------------------------------------------------------------------
def test_a_built_in_example_has_no_maker_and_an_agents_template_names_its_run(lib):
    client, data, _ = lib
    hidden_world(client, data)
    answer = body(get(client, "/api/vault/library?kind=template&origin=base,starter,agent&limit=100"))
    by_origin: dict[str, list] = {}
    for item in answer["items"]:
        by_origin.setdefault(item["origin"], []).append(item["made_by"])
    assert len(by_origin["starter"]) == STARTERS and set(map(repr, by_origin["starter"])) == {"None"}, "the built-in examples, none with a maker"
    assert by_origin["base"] == [None] * len(SHIPPED_GENERICS) and by_origin["agent"] == [{"run": "j2-made", "workflow": "W-3", "date": "2026-11-03 16:11:11"}], "the built-ins are the engine's three generics (nine before D591; goal since D782), none with a maker"
    rule = LIB.classify_version(("prd", "problem", "x", 1), {"made_by": {"run": "r1"}, "sha": "a" * 64}, {("prd", "problem", "x", 1): ("a" * 64, False)})
    assert rule == ("starter", None, False)


# ---- i: the body of a built-in example names no maker --------------------------------------------------------------------------------------------
def test_the_body_of_a_built_in_example_names_no_maker_and_an_agents_template_keeps_its_run_line(lib):
    client, data, _ = lib
    hidden_world(client, data)
    starters = body(get(client, "/api/vault/library?kind=template&origin=starter&limit=100"))["items"]
    assert len(starters) == STARTERS and all(i["origin"] == "starter" for i in starters)
    for item in (starters[0], starters[len(starters) // 2], starters[-1]):                       # a spread of the shipped examples
        meta = json.loads((data / item["path"].removesuffix(".md").rsplit("/v", 1)[0] / f"v{item['version']}" / "meta.json").read_text())
        assert meta["made_by"]["run"], "the seed does carry a maker: the note must not repeat it"
        text = body(get(client, f"/api/vault/doc?path={item['path']}"))["content"]
        assert text.startswith("# ") and "## Fields" in text, "not vacuous: the note is the rendered template"
        assert "Made by run" not in text and meta["made_by"]["run"] not in text, item["path"]
    agent = body(get(client, "/api/vault/doc?path=library/website/pages/made/v1.md"))["content"]
    assert "- Made by run `j2-made`, workflow W-3, on 2026-11-03 16:11:11" in agent


def test_render_template_drops_the_maker_line_for_a_starter_only():
    spec = {"name": "T", "fields": []}
    meta = {"made_by": {"run": "j2-x", "workflow": "W-1", "date": "2026-11-03"}, "created": "2026-11-03T16:11:11"}
    kw = {"artifact": "prd", "section": "Problem", "version": 1}
    assert "Made by run `j2-x`" not in R.render_template(spec, meta, origin="starter", **kw) and "j2-x" not in R.render_template(spec, meta, origin="starter", **kw)
    for origin in ("agent", "base", None):
        assert "- Made by run `j2-x`, workflow W-1, on 2026-11-03" in R.render_template(spec, meta, origin=origin, **kw), origin
    assert "- Created 2026-11-03T16:11:11" in R.render_template(spec, meta, origin="starter", **kw), "what is left is the date the record was made"


# ---- j: the cost is paid once per derived state ------------------------------------------------------------------------------------------------
def test_two_thousand_versions_read_their_meta_once_per_derived_state(db, settings, monkeypatch):
    seed_org(db, [("web", "Web")])
    for i in range(sources.LIBRARY_VERSIONS_CAP):
        make_library_version(settings.data_dir, "prd", "problem", f"t{i:04d}", 1, name=f"Template {i:04d}", section="Problem")
    reads: list[str] = []
    real = sources.read_json
    monkeypatch.setattr(sources, "read_json", lambda path, root: (reads.append(path), real(path, root))[1])
    now = [1000.0]
    svc = VaultService(db, settings.data_dir, cache_ttl=5.0, clock=lambda: now[0])
    assert len(svc.tree()["library"]["templates"]) == sources.LIBRARY_VERSIONS_CAP
    first = sum(1 for p in reads if p.endswith("meta.json"))
    assert first == sources.LIBRARY_VERSIONS_CAP, "one meta.json read for each version"
    svc.library(limit=100)
    svc.library(origin="agent", q="0001")
    svc.tree()
    now[0] += 4.0
    svc.library(limit=100)
    assert sum(1 for p in reads if p.endswith("meta.json")) == first, "within the cache time no request reads a meta.json again"
    assert svc.library(limit=100)["counts"]["agent"] == sources.LIBRARY_VERSIONS_CAP and service_module.CACHE_TTL_S > 0


# ---- l: a card says how many fields a template has, what it extends and how many runs reused it (LIB-8, LIB-10) -----------------------------------------
FIELDS3 = [{"name": n, "type": "string", "required": False, "description": n} for n in ("a", "b", "c")]


def item_of(client, title, **query):
    answer = body(get(client, "/api/vault/library?kind=template&limit=100" + "".join(f"&{k}={v}" for k, v in query.items())))
    return next(i for i in answer["items"] if i["title"] == title)


def test_a_template_item_carries_its_field_count_and_the_exact_id_it_extends(lib):
    client, data, _ = lib
    make_library_version(data, "website", "pages", "checkout", 1, name="Checkout pages", section="Pages", fields=FIELDS3, extends="website/pages@generic/1")
    make_library_version(data, "website", "pages", "plain", 1, name="Plain pages", section="Pages")
    bare = make_library_version(data, "website", "pages", "bare", 1, name="Bare pages", section="Pages")
    spec = json.loads((bare / "spec.json").read_text())
    del spec["fields"]
    (bare / "spec.json").write_text(json.dumps(spec))
    got = item_of(client, "Checkout pages", origin="agent")
    assert (got["fields"], got["extends"]) == (3, "website/pages@generic/1")
    plain = item_of(client, "Plain pages", origin="agent")
    assert (plain["fields"], plain["extends"]) == (1, None), "a record that extends nothing says null, not an empty id"
    assert (item_of(client, "Bare pages", origin="agent")["fields"], ) == (None, ), "a record that lists no fields has an unknown count, not a zero"
    generic = item_of(client, "WEBSITE generic template", origin="base")
    doc = json.loads((sources.GENERIC_DIR / "website" / "generic.json").read_text())
    assert generic["fields"] == sum(len(t["fields"]) for t in doc["templates"]) > 0 and generic["extends"] is None, "a generic holds the fields of all its sections"


def test_field_count_and_extends_read_a_record_that_is_not_what_it_should_be():
    assert LIB.field_count({"fields": [{"name": "a"}, "junk", 3, {"name": "b"}]}) == 2 and LIB.field_count({"fields": []}) == 0
    assert LIB.field_count({"fields": "no"}) is None and LIB.field_count(None) is None and LIB.field_count([]) is None
    assert LIB.field_count({"templates": [{"fields": [{"name": "a"}]}, {"fields": [{"name": "b"}, {"name": "c"}]}, {"name": "no fields"}]}) == 3
    assert LIB.extends_of({"extends": "  prd/goals@generic/1 "}) == "prd/goals@generic/1" and LIB.extends_of({"extends": 4}) is None and LIB.extends_of({"extends": " "}) is None


def used_world(client, data):
    """One template an agent made (run `j2-made`), used by two runs that follow it and a third run recorded only in its own meta.json; the website generic is used by all three disk runs."""
    vdir = make_library_version(data, "website", "pages", "made", 1, name="Made by an agent", section="Pages")
    meta = json.loads((vdir / "meta.json").read_text())
    meta["used_by"] = [{"run": "j2-made", "action": "created"}, {"run": "j2-older", "action": "extended"}, {"run": "j2-older", "action": "reused"}, {"run": "j2-used-1", "action": "reused"}]
    (vdir / "meta.json").write_text(json.dumps(meta))
    follows = [{"artifact": "website", "section": "Pages", "kind": "specialised", "template": "Made by an agent", "version": 1},
               {"artifact": "website", "section": "Contact", "kind": "generic", "template": "WEBSITE/1 \u00b7 Contact", "version": 1}]
    rows = [{"file": "pages.md", "type": "website", "kind": "type"}, {"file": "copy.md", "type": "website", "kind": "type"}]      # two documents of the run follow the same decisions
    for n in (1, 2):
        make_run(data, "web", f"j2-used-{n}", {"pages.md": "# Pages\n", "copy.md": "# Copy\n"}, artifacts=rows, templates=follows)
    make_run(data, "web", "j2-used-3", {"pages.md": "# Pages\n"}, artifacts=rows[:1], templates=follows[1:])
    return "library/website/pages/made/v1.md"


def test_an_item_says_how_many_runs_used_it_counting_a_run_once_and_never_its_maker(lib):
    client, data, _ = lib
    used_world(client, data)
    made = item_of(client, "Made by an agent", origin="agent")
    assert made["reused"] == 3, "runs j2-used-1 and j2-used-2 (relations), j2-older (its own record, twice), once each; j2-made made it and j2-used-1 is in both records"
    assert item_of(client, "WEBSITE generic template", origin="base")["reused"] == 3, "the generic base was the template of the Contact section of three runs"


def test_a_built_in_example_counts_no_run_of_the_machine_that_shipped_it(lib, monkeypatch):
    client, data, tmp = lib
    shutil.rmtree(data / "library", ignore_errors=True)
    monkeypatch.setattr(sources, "SEED_INDEX", seed_index(tmp / "seed.json", [("same", 1, SHA_A)]))
    vdir = make_library_version(data, "website", "pages", "same", 1, name="Same as the seed", section="Pages", sha=SHA_A)
    meta = json.loads((vdir / "meta.json").read_text())
    meta["used_by"] = [{"run": "j2-elsewhere-1", "action": "reused"}, {"run": "j2-elsewhere-2", "action": "reused"}]
    (vdir / "meta.json").write_text(json.dumps(meta))
    starter = item_of(client, "Same as the seed", origin="starter")
    assert starter["origin"] == "starter" and starter["reused"] == 0


def test_reuse_counts_reads_runs_not_documents_and_not_lineage():
    def note(nid, kind, run=None, made_by=None):
        return Note(id=nid, kind=kind, title=nid, run=run, made_by=made_by)
    tpl, gen = note("library/prd/g/s/v1.md", "template", made_by={"run": "j2-maker"}), note("library/prd/generic.md", "template")
    docs = [note(f"d/{i}.md", "artifact", run=run) for i, run in enumerate(("j2-a", "j2-a", "j2-b", "j2-maker"))]
    corpus = Corpus(notes={n.key: n for n in (tpl, gen, *docs)})
    corpus.relations = [Relation(d.id, tpl.id, "note", "extends") for d in docs] + [Relation(tpl.id, gen.id, "note", "extends"), Relation(docs[0].id, f"run:web/j2-a", "run", "produced_by"),
                                                                                   Relation(docs[0].id, gen.id, "note", "refs")]
    assert LIB.reuse_counts(corpus) == {tpl.id: 2}, "documents j2-a twice is one run, the maker's own run is no reuse, lineage and refs are not use"
    pack = note("library/skills/money.md", "skill")
    corpus.notes[pack.key] = pack
    corpus.relations.append(Relation(docs[0].id, pack.id, "note", "followed", {"basis": "team_pack"}))
    assert LIB.reuse_counts(corpus) == {tpl.id: 2}, "`followed` is the pack a team follows now, not a run's use of it: no run records which pack it used"
    corpus.relations.append(Relation(docs[1].id, pack.id, "note", "extends"))
    assert LIB.reuse_counts(corpus) == {tpl.id: 2}, "only a template is reused: a skill note is never counted, whatever points at it"
    assert LIB.reuse_counts(corpus, {tpl.id: {"j2-b", "j2-c"}}) == {tpl.id: 3}, "a run both records name counts once"
    assert LIB.reuse_counts(Corpus(), {}) == {}
    assert LIB.recorded_runs({"used_by": [{"run": "j2-a", "action": "created"}, {"run": "j2-b"}, "junk", {"run": 4}]}, "agent") == {"j2-b"}
    assert LIB.recorded_runs({"used_by": [{"run": "j2-b"}]}, "starter") == frozenset() and LIB.recorded_runs(None, "agent") == frozenset()


def test_the_reuse_count_is_derived_once_per_build_not_per_page(lib, monkeypatch):
    client, data, _ = lib
    used_world(client, data)
    calls: list[int] = []
    real = LIB.reuse_counts
    monkeypatch.setattr(LIB, "reuse_counts", lambda *a, **k: (calls.append(1), real(*a, **k))[1])
    client.app.state.vault.cache_ttl = 60.0
    client.app.state.vault._snap = None                                              # the next request builds, and the two after it reuse that build
    for offset in (0, 24, 48):
        body(get(client, f"/api/vault/library?kind=template&limit=24&offset={offset}"))
    assert len(calls) <= 1, "one count for three pages"
