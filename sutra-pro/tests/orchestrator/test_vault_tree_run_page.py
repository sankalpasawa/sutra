"""`GET /api/vault/tree?run=<ref>&offset=&limit=`: one run's notes a page at a time, through the real app. The default tree is pinned (keys, their order and every value of a
small world) so the new parameters cannot change what a client reads today; a page is a slice of the tree's own list for that run (no overlap, no gap, the struck row last);
every bad parameter is the app's 422 and an unknown run the plain `not_found`. Every URL asserted is the whole path and query string."""
import json
import os

import pytest
from fastapi.testclient import TestClient
from orchestrator.test_projects_adopt import BASE, make_app
from orchestrator.vault_rig import NOW, add_task, hide_dept, make_run, seed_org

RUN = "j2-20261201-100000-1"
RUN2 = "j2-20261202-100000-2"
RUN3 = "j2-20261203-100000-3"
TREE = "/api/vault/tree"


@pytest.fixture
def world(tmp_path, monkeypatch):
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path / "claude"))          # the real ~/.claude is never looked at
    app, _connector = make_app(tmp_path, vault_v1=True)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        seed_org(services.db, [("web", "Web"), ("sales", "Sales")])
        add_task(services.db, "t-1", "web", RUN, "Build it", created_at=NOW)
        add_task(services.db, "t-2", "web", RUN2, "Polish it", created_at=NOW + 10)
        add_task(services.db, "t-3", "sales", RUN3, "Quote it", created_at=NOW + 20)
        assert client.get(TREE).status_code == 200                                              # the first request makes the service; then every request derives afresh
        app.state.vault.cache_ttl = 0.0
        yield client, services.settings.data_dir


def body(response):
    assert response.status_code == 200, response.text
    return response.json()


def refused(response, status=422, code="validation"):
    assert response.status_code == status, response.text
    error = response.json()["error"]
    assert error["code"] == code and isinstance(error["message"], str) and isinstance(error["details"], dict) and set(response.json()) == {"error"}
    return error


def stamped(data, run, names, base=1_793_000_000):
    """Give the documents of a run distinct times: the later in `names`, the newer."""
    for i, name in enumerate(names):
        path = data / "departments" / "web" / "runs" / run / name
        os.utime(path, (base + i, base + i))


def run_docs(tree, run=RUN):
    return next(r for d in tree["departments"] for r in d["runs"] if r["id"] == run)["docs"]


# ---- the default response is the one a client reads today ----------------------------------------------------------------------------------------
def test_the_default_tree_is_byte_for_byte_the_tree_of_today(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n", "artifacts/plan.md": "# Plan\n"})
    stamped(data, RUN, ["prd.md", "artifacts/plan.md"])
    raw = client.get(TREE)
    assert raw.status_code == 200
    got = json.loads(raw.text, object_pairs_hook=lambda pairs: pairs)                   # (key, value) lists: the ORDER of keys is part of the pin
    assert [k for k, _ in got] == ["departments", "unfiled", "library", "notes", "transcripts", "doc_rows", "truncated", "generated_at"]
    tree = body(client.get(TREE))
    assert isinstance(tree.pop("generated_at"), int)
    web_run = tree["departments"][0]["runs"][0]
    assert list(web_run) == ["id", "title", "status", "task_id", "mtime", "count", "docs"] and list(tree["departments"][0]) == ["ref", "name", "count", "runs"]
    assert list(web_run["docs"][1]) == ["path", "title", "label", "name", "mtime", "missing", "kind", "type", "type_label", "dept", "run"]
    assert tree == {
        "departments": [
            {"ref": "web", "name": "Web", "count": 2, "runs": [{
                "id": RUN, "title": "Build it", "status": "done", "task_id": "t-1", "mtime": web_run["mtime"], "count": 2, "docs": [
                    {"path": f"departments/web/runs/{RUN}/artifacts/plan.md", "title": "Plan", "label": "Plan", "name": "plan", "mtime": 1_793_000_001, "missing": False,
                     "kind": "artifact", "dept": "web", "run": RUN},
                    {"path": f"departments/web/runs/{RUN}/prd.md", "title": "PRD", "label": "PRD", "name": "prd", "mtime": 1_793_000_000, "missing": False,
                     "kind": "artifact", "type": "prd", "type_label": "Website product requirements", "dept": "web", "run": RUN}]}]},
            {"ref": "sales", "name": "Sales", "count": 0, "runs": []}],
        "unfiled": [], "library": {"templates": [], "skills": []}, "notes": [], "transcripts": [],
        "doc_rows": 2, "truncated": False}


def test_a_page_of_a_run_does_not_cut_the_whole_tree_that_follows_it(world):
    client, data = world
    make_run(data, "web", RUN, {f"d{i}.md": f"# D{i}\n" for i in range(5)})
    before = run_docs(body(client.get(TREE)))
    body(client.get(f"{TREE}?run=run:web/{RUN}&offset=1&limit=2"))
    after = run_docs(body(client.get(TREE)))
    assert len(before) == 5 and [d["path"] for d in after] == [d["path"] for d in before]


# ---- a page is a slice of the run's own list -----------------------------------------------------------------------------------------------------
def test_pages_are_slices_of_the_runs_list_in_the_trees_order_with_no_overlap_and_no_gap(world):
    client, data = world
    names = [f"d{i}.md" for i in range(7)]
    make_run(data, "web", RUN, {n: f"# {n}\n" for n in names})
    stamped(data, RUN, names)
    whole = run_docs(body(client.get(TREE)))
    assert [d["name"] for d in whole] == ["d6", "d5", "d4", "d3", "d2", "d1", "d0"], "newest first, as the tree lists them"
    first = body(client.get(f"{TREE}?run=run:web/{RUN}&offset=0&limit=3"))
    second = body(client.get(f"{TREE}?run=run:web/{RUN}&offset=3&limit=3"))
    third = body(client.get(f"{TREE}?run=run:web/{RUN}&offset=6&limit=3"))
    assert [d["name"] for d in first["docs"]] == ["d6", "d5", "d4"] and [d["name"] for d in second["docs"]] == ["d3", "d2", "d1"] and [d["name"] for d in third["docs"]] == ["d0"]
    assert first["docs"] + second["docs"] + third["docs"] == whole, "the pages are the tree's own rows, whole"
    assert list(first) == ["id", "title", "status", "task_id", "mtime", "count", "docs", "ref", "dept", "total", "offset", "limit", "truncated", "generated_at"]
    assert (first["ref"], first["dept"], first["id"], first["title"], first["status"], first["task_id"], first["count"], first["total"]) == (f"run:web/{RUN}", "web", RUN, "Build it", "done", "t-1", 7, 7)
    assert (first["offset"], first["limit"], third["offset"], third["limit"], third["truncated"]) == (0, 3, 6, 3, False)
    past = body(client.get(f"{TREE}?run=run:web/{RUN}&offset=7&limit=3"))
    assert past["docs"] == [] and past["total"] == 7, "past the end is an empty page that still says how many there are"


def test_a_page_with_no_offset_and_no_limit_is_the_first_twenty_four_the_libraries_default(world):
    client, data = world
    make_run(data, "web", RUN, {f"d{i:02d}.md": f"# D{i:02d}\n" for i in range(30)})
    page = body(client.get(f"{TREE}?run=run:web/{RUN}"))
    assert (page["offset"], page["limit"], len(page["docs"]), page["total"]) == (0, 24, 24, 30)
    assert [d["path"] for d in page["docs"]] == [d["path"] for d in run_docs(body(client.get(TREE)))][:24]
    assert len(body(client.get(f"{TREE}?run=run:web/{RUN}&limit=100"))["docs"]) == 30


def test_a_run_of_six_hundred_and_thirty_documents_is_read_in_pages_of_a_hundred_with_every_one_once(world):
    client, data = world
    make_run(data, "web", RUN, {f"top{i:02d}.md": f"# Top {i:02d}\n" for i in range(30)} | {f"artifacts/a{i:03d}.md": f"# Art {i:03d}\n" for i in range(600)})
    whole = [d["path"] for d in run_docs(body(client.get(TREE)))]
    paths: list[str] = []
    for offset in range(0, 700, 100):
        page = body(client.get(f"{TREE}?run=run:web/{RUN}&offset={offset}&limit=100"))
        assert page["total"] == 630 and page["count"] == 630
        paths += [d["path"] for d in page["docs"]]
    assert len(paths) == 630 and paths == whole and len(set(paths)) == 630


def test_a_struck_row_is_the_last_row_counts_in_the_total_and_never_in_the_count(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n", "hld.md": "# HLD\n"},
             artifacts=[{"file": "prd.md", "type": "prd", "kind": "type"}, {"file": "hld.md", "type": "hld", "kind": "type"}, {"file": "gone.md", "type": "lld", "kind": "type"}])
    page = body(client.get(f"{TREE}?run=run:web/{RUN}&offset=2&limit=1"))
    assert (page["total"], page["count"], len(page["docs"])) == (3, 2, 1)
    assert page["docs"][0]["path"].endswith("/gone.md") and page["docs"][0]["missing"] is True and page["docs"][0]["mtime"] is None


def test_a_run_the_tree_leaves_out_for_having_nothing_to_show_is_an_empty_page_not_an_error(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n"})                                          # RUN2 has no folder
    tree = body(client.get(TREE))
    assert run_docs(tree, RUN) and all(r["id"] != RUN2 for d in tree["departments"] for r in d["runs"])
    page = body(client.get(f"{TREE}?run=run:web/{RUN2}"))
    assert (page["docs"], page["total"], page["count"], page["title"], page["ref"]) == ([], 0, 0, "Polish it", f"run:web/{RUN2}")


def test_truncated_says_the_corpus_was_folded_by_its_cap_on_a_page_too(world):
    client, data = world
    make_run(data, "web", RUN, {f"d{i}.md": f"# D{i}\n" for i in range(8)})
    client.app.state.vault.cap = 5
    page = body(client.get(f"{TREE}?run=run:web/{RUN}&limit=2"))
    assert page["truncated"] is True and page["total"] == 5 and len(page["docs"]) == 2


# ---- bad parameters are the app's 422, an unknown run the plain not_found -------------------------------------------------------------------------
@pytest.mark.parametrize("query", ["limit=0", "limit=101", "limit=-1", "limit=x", "offset=-1", "offset=100001", "offset=x", "offset=1.5"])
def test_a_bad_offset_or_limit_is_a_422_never_ignored(world, query):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n"})
    refused(client.get(f"{TREE}?run=run:web/{RUN}&{query}"))


def test_the_bounds_themselves_are_allowed(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n"})
    assert body(client.get(f"{TREE}?run=run:web/{RUN}&offset=100000&limit=100"))["docs"] == []
    assert len(body(client.get(f"{TREE}?run=run:web/{RUN}&offset=0&limit=1"))["docs"]) == 1


@pytest.mark.parametrize("query", ["offset=0", "limit=10", "offset=0&limit=10"])
def test_offset_or_limit_without_a_run_is_a_422_that_names_run(world, query):
    client, _ = world
    error = refused(client.get(f"{TREE}?{query}"))
    assert error["details"]["violations"][0]["path"] == "run"


@pytest.mark.parametrize("ref", ["", "web", f"web/{RUN}", "run:web", f"run:web/{RUN}/extra", f"run:/{RUN}", f"agent:web/{RUN}/W-1", f"departments/web/runs/{RUN}/prd.md", f"RUN:web/{RUN}"])
def test_a_ref_that_is_not_a_run_ref_is_a_422(world, ref):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n"})
    error = refused(client.get(TREE, params={"run": ref}))
    assert error["details"]["violations"][0]["path"] == "run"


def test_an_unknown_run_or_department_or_a_hidden_one_is_the_same_plain_not_found(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n"})
    for ref in ("run:web/j2-20261209-100000-9", f"run:nowhere/{RUN}", f"run:sales/{RUN}"):
        assert refused(client.get(f"{TREE}?run={ref}"), 404, "not_found")["details"]["kind"] == "not_found"
    hide_dept(client.app.state.services.db, "web")
    refused(client.get(f"{TREE}?run=run:web/{RUN}"), 404, "not_found")


def test_a_run_ref_is_read_the_same_percent_encoded(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n"})
    encoded = body(client.get(f"{TREE}?run=run%3Aweb%2F{RUN}&offset=0&limit=5"))
    plain = body(client.get(f"{TREE}?run=run:web/{RUN}&offset=0&limit=5"))
    assert encoded["docs"] and {**encoded, "generated_at": 0} == {**plain, "generated_at": 0}


def test_the_route_still_writes_nothing_and_takes_no_other_method(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n"})
    before = sorted(str(p) for p in data.rglob("*") if p.is_file())
    body(client.get(f"{TREE}?run=run:web/{RUN}&offset=0&limit=5"))
    for method in ("POST", "PUT", "PATCH", "DELETE"):
        assert client.request(method, f"{TREE}?run=run:web/{RUN}", json={}).status_code in (404, 405)
    assert sorted(str(p) for p in data.rglob("*") if p.is_file()) == before
