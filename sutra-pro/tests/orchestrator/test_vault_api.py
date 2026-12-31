"""The Vault routes (SUTRA_VAULT_V1) through the real app: off, nothing exists; on, every route is a read, every refusal is the app's envelope and the same plain
`not_found` for a path that is missing, malformed or escaping, a record is never taken for a document, and nothing renderable or secret crosses the wire."""
import asyncio
import os
import time

import pytest
from fastapi.testclient import TestClient
from orchestrator.test_projects_adopt import BASE, make_app
from orchestrator.vault_rig import NOW, add_task, make_library_version, make_run, make_transcript, routes_under, seed_org, set_owner_notes

RUN = "j2-20261201-100000-1"
RUN2 = "j2-20261202-100000-2"
PRD = "# Product requirements\n\nThe checkout is slow. See [[hld]] and [[Nothing here]].\n"
HLD = "# High level design\n\nTraces to [[prd]]. Uses the `[[not a link]]` code.\n"
LLD = "# Low level design\n\nBuilt on [[High level design|the HLD]].\n"
ROUTES = ("tree", "doc?path=x.md", "search?q=x", "resolve?ref=x", "filing?path=x.md", "links?path=x.md", "graph?scope=global")


@pytest.fixture
def vault(tmp_path, monkeypatch):
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude"))          # the real ~/.claude is never looked at
    app, _connector = make_app(tmp_path, vault_v1=True)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        data = services.settings.data_dir
        seed_org(services.db, [("web", "Web"), ("sales", "Sales")])
        add_task(services.db, "t-1", "web", RUN, "Build the checkout page", created_at=NOW)
        add_task(services.db, "t-2", "sales", RUN2, "Quote the order", created_at=NOW + 10)
        rows = [{"file": "prd.md", "type": "prd", "kind": "type", "workflows": ["W-1"], "workflow": "W-1", "depends_on": []},
                {"file": "hld.md", "type": "hld", "kind": "type", "workflows": ["W-2"], "workflow": "W-2", "depends_on": ["prd"]},
                {"file": "lld.md", "type": "lld", "kind": "type", "workflows": ["W-3"], "workflow": "W-3", "depends_on": ["prd", "hld"]}]
        make_run(data, "web", RUN, {"prd.md": PRD, "hld.md": HLD, "lld.md": LLD}, artifacts=rows)
        make_run(data, "sales", RUN2, {"quote.md": "# Quote\n\nA quote for the order.\n"})
        body(get(client, "tree"))                                                           # the first request makes the service; then every request derives afresh
        app.state.vault.cache_ttl = -1.0
        yield client, services, tmp_path


def get(client, url):
    return client.get("/api/vault/" + url)


def body(response):
    assert response.status_code == 200, response.text
    return response.json()


def err(response, status=404, code="not_found", kind=None):
    assert response.status_code == status, response.text
    error = response.json()["error"]
    assert error["code"] == code and isinstance(error["message"], str) and isinstance(error["details"], dict) and set(response.json()) == {"error"}
    if kind:
        assert error["details"]["kind"] == kind
    return error


BASE_PATH = f"departments/web/runs/{RUN}"


# ---- the switch ------------------------------------------------------------------------------------------------------------------------------
def test_with_the_switch_off_no_vault_route_exists(tmp_path, monkeypatch):
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude"))
    app, _ = make_app(tmp_path)
    assert not routes_under(app, "/api/vault") and routes_under(app, "/api/departments"), "the walk finds routes that exist, so an empty answer for the Vault means none"
    with TestClient(app, base_url=BASE) as client:
        for url in ROUTES:
            assert get(client, url).status_code == 404, url
        assert app.state.services.db.conn().execute("SELECT count(*) FROM tasks").fetchone()[0] == 0 and getattr(app.state, "vault", None) is None


def test_the_flag_is_read_from_the_settings_on_every_request_and_off_says_how_to_turn_it_on(vault):
    client, services, _ = vault
    assert body(get(client, "tree"))["departments"]
    object.__setattr__(services.settings, "vault_v1", False)                                # a server whose settings changed under a mounted router
    try:
        for url in ROUTES:
            error = err(get(client, url), kind="not_found")
            assert "SUTRA_VAULT_V1=1" in error["message"] and error["details"]["flag"] == "SUTRA_VAULT_V1", url
    finally:
        object.__setattr__(services.settings, "vault_v1", True)


def test_every_route_is_a_read_and_nothing_can_write_through_the_vault(vault):
    client, services, tmp = vault
    routes = routes_under(client.app, "/api/vault")
    assert sorted(r.path for r in routes) == sorted(f"/api/vault/{x}" for x in ("tree", "doc", "search", "library", "skill", "template", "resolve", "filing", "links", "graph"))
    assert all(r.methods <= {"GET", "HEAD"} for r in routes), "nine reads (D805 added template), and no other method"
    before = sorted(str(p) for p in tmp.rglob("*") if p.is_file() and "claude" not in p.parts)
    counts = {t: services.db.conn().execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in ("tasks", "meta", "chat_messages", "atoms")}
    for url in ("tree", f"doc?path={BASE_PATH}/prd.md", "search?q=checkout", f"links?path={BASE_PATH}/prd.md", f"graph?path={BASE_PATH}/prd.md", "graph?scope=global"):
        body(get(client, url))
    assert get(client, "/api/vault/template?entry=No such template").status_code == 404, "D805: the detail is read like the rest (an unknown name is a 404)"
    for method in ("post", "put", "patch", "delete"):
        for url in ("tree", f"doc?path={BASE_PATH}/prd.md", "graph"):
            assert client.request(method.upper(), "/api/vault/" + url, json={}).status_code in (404, 405)
    assert sorted(str(p) for p in tmp.rglob("*") if p.is_file() and "claude" not in p.parts) == before, "no file was made, changed or removed"
    assert counts == {t: services.db.conn().execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in counts}


# ---- the five ported reads -------------------------------------------------------------------------------------------------------------------
def test_the_tree_is_department_run_document_with_the_old_contracts_keys(vault):
    client, _, _ = vault
    tree = body(get(client, "tree"))
    assert {"departments", "unfiled", "doc_rows", "truncated", "generated_at", "library", "notes", "transcripts"} <= set(tree)
    web, sales = tree["departments"]
    assert (web["ref"], web["name"], web["count"]) == ("web", "Web", 3) and (sales["ref"], sales["count"]) == ("sales", 1)
    run = web["runs"][0]
    assert (run["id"], run["title"], run["status"], run["count"]) == (RUN, "Build the checkout page", "done", 3)
    assert {"path", "title", "mtime", "missing"} <= set(run["docs"][0]) and {d["path"] for d in run["docs"]} == {f"{BASE_PATH}/{x}.md" for x in ("prd", "hld", "lld")}
    assert tree["truncated"] is False and tree["doc_rows"] >= 4 and tree["library"]["skills"] == [], "a practice pack is not agent output, so it is no listed skill"
    assert tree["departments"][0]["runs"][0]["docs"][0]["type"] in ("prd", "hld", "lld")


def test_doc_gives_the_text_the_filing_and_the_frontmatter(vault):
    client, _, _ = vault
    doc = body(get(client, f"doc?path={BASE_PATH}/hld.md"))
    assert doc["path"] == f"{BASE_PATH}/hld.md" and doc["title"] == "High level design" and doc["content"] == HLD and doc["truncated"] is False
    assert doc["filing"] == {"department": {"ref": "web", "name": "Web"}, "run": {"id": RUN, "title": "Build the checkout page", "status": "done", "task_id": "t-1"},
                             "agent": {"name": "W-2", "agents": ["W-2"]}}
    assert doc["frontmatter"]["kind"] == "artifact" and doc["frontmatter"]["type"] == "hld" and doc["frontmatter"]["run"] == RUN and doc["frontmatter"]["words"] > 3
    assert doc["meta"]["bytes"] == len(HLD)
    assert {x["path"] for x in doc["linked_from"]} == {f"{BASE_PATH}/prd.md", f"{BASE_PATH}/lld.md"} and len(doc["linked_from"]) == 2, "each note once, whatever the number of links"
    assert body(get(client, f"doc?path={BASE_PATH.upper()}/PRD.md"))["path"] == f"{BASE_PATH}/prd.md", "a join key is case-insensitive and the canonical path comes back"


def test_search_puts_title_hits_before_body_hits_and_builds_plain_text_snippets_with_code_point_ranges(vault):
    client, services, _ = vault
    make_run(services.settings.data_dir, "web", "j2-20261203-100000-3", {"notes.md": "# Notes\n\n<script>alert(1)</script> \U0001F600\U0001F600 the **checkout** page is `slow`\n",
                                                                       "checkout-plan.md": "# Checkout plan\n\nNothing else.\n"})
    add_task(services.db, "t-3", "web", "j2-20261203-100000-3", "Third", created_at=NOW + 20)
    result = body(get(client, "search?q=checkout"))
    paths = [d["path"] for d in result["documents"]]
    assert paths[0].endswith("checkout-plan.md"), "a title hit comes first"
    assert {p.rsplit("/", 1)[-1] for p in paths} >= {"notes.md", "prd.md"} and result["counts"]["documents"] == len(paths)
    note = next(d for d in result["documents"] if d["path"].endswith("notes.md"))
    text, ranges = note["snippet"]["text"], note["snippet"]["ranges"]
    assert "<" not in text and ">" not in text and "*" not in text and "`" not in text, "nothing renderable crosses the wire"
    assert ranges and all(text[a:b].lower() == "checkout" for a, b in ranges), "ranges are in code points: the emoji before the hit are two characters, not four bytes"
    assert note["filing"] == {"department": "Web", "run": "Third"}
    assert any(r["kind"] == "run" and r["ref"] == f"run:web/{RUN}" and r["matched_on"] == ["title"] for r in body(get(client, "search?q=checkout"))["records"])
    assert any(r["kind"] == "department" and r["ref"] == "sales" for r in body(get(client, "search?q=sale"))["records"])
    make_run(services.settings.data_dir, "web", "j2-20261203-100000-3", {"snake.md": "# Snake\n\nUse the snake_case name and C# too.\n"})
    assert [d["path"].rsplit("/", 1)[-1] for d in body(get(client, "search?q=snake_case"))["documents"]] == ["snake.md"]
    snippet = body(get(client, "search?q=snake_case"))["documents"][0]["snippet"]
    assert snippet["ranges"] and all(snippet["text"][a:b].lower() == "snake case" for a, b in snippet["ranges"]), "the snippet marks the words as the plain text shows them"
    assert body(get(client, "search?q="))["documents"] == [] and body(get(client, "search?q=zzzzzz"))["counts"] == {"documents": 0, "records": 0}


def test_resolve_is_the_only_translator_and_answers_a_typed_target(vault):
    client, services, _ = vault
    assert body(get(client, f"resolve?ref={BASE_PATH}/prd.md"))["target"] == {"type": "doc", "path": f"{BASE_PATH}/prd.md"}
    assert body(get(client, f"resolve?ref={BASE_PATH}/prd"))["target"]["path"] == f"{BASE_PATH}/prd.md", "`.md` is optional on a path"
    assert body(get(client, "resolve?ref=" + "[[High level design|the HLD]]"))["target"] == {"type": "doc", "path": f"{BASE_PATH}/hld.md"}
    assert body(get(client, "resolve?ref=web"))["target"] == {"type": "department", "ref": "web", "name": "Web"}
    assert body(get(client, f"resolve?ref={RUN2}"))["target"] == {"type": "run", "dept": "sales", "id": RUN2, "ref": f"run:sales/{RUN2}"}
    assert body(get(client, f"resolve?ref=run:web/{RUN}"))["target"]["type"] == "run"
    assert body(get(client, "resolve?link=Quote"))["target"]["path"].endswith("quote.md"), "the old contract's `link` is still accepted"
    error = err(get(client, "resolve?ref=nothing-named-this"))
    assert "nothing named" in error["message"]
    err(get(client, "resolve?ref="))
    err(get(client, f"resolve?ref=run:web/j2-nope"))
    assert services is not None


def test_a_bare_name_that_names_several_notes_picks_the_newest_and_lists_the_rest(vault):
    client, services, _ = vault
    make_run(services.settings.data_dir, "web", "j2-20261203-100000-3", {"prd.md": "# Product requirements\n\nNewer.\n"}, mtime=int(time.time()) + 5000)
    add_task(services.db, "t-3", "web", "j2-20261203-100000-3", "Third", created_at=NOW + 20)
    resolved = body(get(client, "resolve?ref=Product requirements"))
    assert resolved["target"]["path"] == "departments/web/runs/j2-20261203-100000-3/prd.md" and resolved["also"] == [{"type": "doc", "path": f"{BASE_PATH}/prd.md"}]
    near = body(get(client, f"resolve?ref=prd&source={BASE_PATH}/hld.md"))
    assert near["target"]["path"] == f"{BASE_PATH}/prd.md", "from a note, the one in its own run comes before a newer one elsewhere"


def test_filing_is_the_department_the_run_and_the_builder(vault):
    client, _, _ = vault
    filing = body(get(client, f"filing?path={BASE_PATH}/lld.md"))
    assert filing["filing"]["department"]["name"] == "Web" and filing["filing"]["run"]["title"] == "Build the checkout page" and filing["filing"]["agent"]["name"] == "W-3"
    assert body(get(client, "filing?path=library/skills/product-build.md"))["filing"] == {"department": None, "run": None, "agent": None}


# ---- refusals --------------------------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("path", ["../../../etc/passwd", "/etc/passwd", "~/x.md", "..%2f..%2fetc%2fpasswd.md", "departments/web/../../../x.md", "a\\b.md", "a:b.md",
                                  "departments/web/runs/" + RUN + "/prd.txt", "", "   ", ".md", "departments/web/runs/" + RUN + "/.env",
                                  "departments/web/runs/" + RUN + "/secrets.md", "x" * 1001 + ".md", "dep\x00artments/x.md", "run:web/" + RUN])
def test_a_path_that_escapes_names_a_record_or_is_not_a_document_is_the_same_plain_refusal(vault, path):
    client, _, _ = vault
    for route in ("doc", "filing", "links"):
        response = client.get(f"/api/vault/{route}", params={"path": path})
        if response.status_code == 422:                                                    # the length limit of the query itself: still the envelope
            assert response.json()["error"]["code"] == "validation"
        else:
            err(response, kind="not_found")
    response = client.get("/api/vault/graph", params={"path": path})
    assert response.status_code in (404, 422) and "error" in response.json()


def test_an_escaping_path_learns_nothing_the_message_is_the_same_whether_the_file_exists_or_not(vault, tmp_path):
    client, _, _ = vault
    (tmp_path / "outside.md").write_text("# SECRET-MARKER-7f3a9c\n")
    real = client.get("/api/vault/doc", params={"path": "../../../../" + str(tmp_path).lstrip("/") + "/outside.md"})
    none = client.get("/api/vault/doc", params={"path": "../../../../" + str(tmp_path).lstrip("/") + "/nothing.md"})
    assert real.status_code == none.status_code == 404 and real.json()["error"]["code"] == none.json()["error"]["code"] and "SECRET-MARKER-7f3a9c" not in real.text


def test_a_record_ref_is_never_taken_for_a_path_and_a_path_never_for_a_ref(vault):
    client, _, _ = vault
    err(get(client, f"doc?path=run:web/{RUN}"), kind="not_found")
    err(get(client, "doc?path=web"))
    assert body(get(client, "resolve?ref=web"))["target"]["type"] == "department", "resolve is the translator"
    err(get(client, "graph?scope=local&path=run:web/" + RUN))


def test_what_a_team_wrote_into_a_folder_of_its_own_opens_is_searched_and_counts(vault):
    client, services, _ = vault
    make_run(services.settings.data_dir, "sales", RUN2, {}, files={"product/item-1.md": "# The first item\n\nLittle Fig opens at eight.\n"},
             artifacts=[{"file": "product/item-1.md", "kind": "type", "type": "notes", "form": "file"}])
    path = f"departments/sales/runs/{RUN2}/product/item-1.md"
    team = next(d for d in body(get(client, "tree"))["departments"] if d["ref"] == "sales")
    assert team["count"] == 2 and {d["path"]: d["missing"] for d in team["runs"][0]["docs"]} == {path: False, f"departments/sales/runs/{RUN2}/quote.md": False}
    assert "opens at eight" in body(get(client, "doc?path=" + path))["content"]
    assert [d["path"] for d in body(get(client, "search?q=little%20fig"))["documents"]] == [path]


def test_a_row_the_engine_listed_and_the_disk_lacks_is_a_mismatch_not_a_plain_miss(vault):
    client, services, _ = vault
    make_run(services.settings.data_dir, "sales", RUN2, {"quote.md": "# Quote\n"}, artifacts=[{"file": "quote.md", "kind": "record"}, {"file": "gone.md", "kind": "type", "type": "prd"}])
    tree = body(get(client, "tree"))
    rows = {d["path"]: d for dept in tree["departments"] for r in dept["runs"] for d in r["docs"]}
    gone = rows[f"departments/sales/runs/{RUN2}/gone.md"]
    assert gone["missing"] is True and gone["mtime"] is None and next(d for d in tree["departments"] if d["ref"] == "sales")["count"] == 1, "listed, struck, never counted"
    for route in ("doc?path=", "filing?path=", "links?path=", "resolve?ref=", "graph?scope=local&path="):
        err(get(client, route + gone["path"]), kind="mismatch")                              # it is listed, struck, and opens no page of any kind
    err(get(client, f"doc?path=departments/sales/runs/{RUN2}/never.md"), kind="not_found")


def test_a_bad_scope_or_depth_is_a_validation_error_in_the_envelope(vault):
    client, _, _ = vault
    for url in ("graph?scope=wide", f"graph?path={BASE_PATH}/prd.md&depth=9", f"graph?path={BASE_PATH}/prd.md&depth=0"):
        response = get(client, url)
        assert response.status_code == 422 and response.json()["error"]["code"] == "validation", url
    err(get(client, "graph?scope=local"))


# ---- what must not cross the wire ------------------------------------------------------------------------------------------------------------
def test_a_secret_value_of_the_environment_never_leaves_in_a_note_a_title_or_a_snippet(vault, monkeypatch):
    client, services, _ = vault
    secret = "hunter2-hunter2-hunter2"
    monkeypatch.setenv("SUTRA_TEST_API_TOKEN", secret)
    make_run(services.settings.data_dir, "web", "j2-20261203-100000-3", {"leak.md": f"# Title {secret}\n\nThe token is {secret} here.\n"})
    add_task(services.db, "t-3", "web", "j2-20261203-100000-3", f"Run with {secret}", created_at=NOW + 20)
    for url in ("tree", "doc?path=departments/web/runs/j2-20261203-100000-3/leak.md", f"search?q={secret}", "search?q=token", "graph?scope=global",
                "links?path=departments/web/runs/j2-20261203-100000-3/leak.md"):
        assert secret not in get(client, url).text, url
    assert "[redacted]" in get(client, "doc?path=departments/web/runs/j2-20261203-100000-3/leak.md").text


def test_a_transcript_is_a_note_off_its_run_and_only_this_runs_transcripts_are_shown(vault):
    client, services, tmp = vault
    run_dir = os.path.realpath(services.settings.data_dir / "departments" / "web" / "runs" / RUN)
    projects = tmp / "claude" / "projects"
    make_transcript(projects, run_dir, "sess-1", prompt="Plan it.", mtime=NOW)
    make_transcript(projects, str(tmp / "elsewhere"), "sess-9", prompt="Mine.")
    tree = body(get(client, "tree"))
    assert [(g["run"], [d["path"] for d in g["docs"]]) for g in tree["transcripts"]] == [(RUN, [f"transcripts/{RUN}/sess-1.md"])]
    doc = body(get(client, f"doc?path=transcripts/{RUN}/sess-1.md"))
    assert doc["kind"] == "transcript" and doc["title"] == "Plan it." and "**Bash** `ls -la`" in doc["content"] and doc["filing"]["run"]["id"] == RUN
    links = body(get(client, f"links?path={BASE_PATH}/prd.md"))
    assert links["run"]["id"] == RUN and [t["path"] for t in links["run"]["transcripts"]] == [f"transcripts/{RUN}/sess-1.md"], "linked from the artifact its run produced"
    assert "sess-9" not in get(client, "tree").text and "Mine." not in get(client, "search?q=Mine").text


def test_templates_skills_and_the_owners_notes_are_notes_too(vault):
    client, services, _ = vault
    make_library_version(services.settings.data_dir, "website", "pages", "checkout-pages", 1, name="Checkout pages", section="Pages")
    set_owner_notes(services.db, [{"id": 1, "group": "about-you", "text": "I run a small shop."}])
    tree = body(get(client, "tree"))
    mine = [r for r in tree["library"]["templates"] if r["path"] == "library/website/pages/checkout-pages/v1.md"]
    assert len(mine) == 1 and mine[0]["template_kind"] == "specialised" and mine[0]["artifact"] == "website" and mine[0]["section"] == "Pages", "(the app's own seed library is listed beside it)"
    assert mine[0].get("type_label") is None, "D840: no list of types labels a template's artifact; a run's own row labels its documents"
    assert not any(r["template_kind"] == "generic" for r in tree["library"]["templates"]) and {r["origin"] for r in tree["library"]["templates"]} == {"agent"}, "the built-ins are not listed"
    generic = body(get(client, "doc?path=library/website/generic.md"))      # the engine ships a generic template for `website` and `design` only (D591 deleted the PRD, HLD and LLD ones)
    assert generic["frontmatter"]["template_kind"] == "generic" and "type_label" not in generic["frontmatter"], "and still open by path (D840: no label)"
    assert [r["path"] for r in tree["notes"]] == ["notes/about-you.md"]
    assert "I run a small shop." in body(get(client, "doc?path=notes/about-you.md"))["content"]
    assert "# Checkout pages" in body(get(client, "doc?path=library/website/pages/checkout-pages/v1.md"))["content"]
    assert "never enforces" in body(get(client, "doc?path=library/skills/money-movement.md"))["content"]
    assert body(get(client, "search?q=small shop"))["documents"][0]["path"] == "notes/about-you.md"


# ---- read ahead ------------------------------------------------------------------------------------------------------------------------------
def test_the_vault_is_derived_ahead_of_the_first_opening_and_a_fault_in_it_holds_up_no_report(vault, monkeypatch):
    from sutra_app.orchestrator.api import diagnostics as diagnostics_api
    client, _services, _tmp = vault
    service, built = client.app.state.vault, []
    real = service.corpus

    def corpus():
        built.append(1)
        if len(built) == 2:
            raise OSError("a disk that does not answer")
        return real()
    monkeypatch.setattr(service, "corpus", corpus)
    for name in ("READ_AHEAD_AFTER_S", "READ_AHEAD_PAUSE_S"):
        monkeypatch.setattr(diagnostics_api, name, 0)
    asyncio.run(diagnostics_api.read_ahead(client.app))
    asyncio.run(diagnostics_api.read_ahead(client.app))
    assert built == [1, 1] and client.app.state.results._read                               # the shelf of results is read after it, both times


def test_with_the_switch_off_nothing_of_the_vault_is_read_ahead(tmp_path, monkeypatch):
    from sutra_app.orchestrator.api import diagnostics as diagnostics_api
    app, _ = make_app(tmp_path)
    monkeypatch.setattr(diagnostics_api, "READ_AHEAD_AFTER_S", 0)
    with TestClient(app, base_url=BASE):
        asyncio.run(diagnostics_api._vault_ahead(app))
        assert getattr(app.state, "vault", None) is None
