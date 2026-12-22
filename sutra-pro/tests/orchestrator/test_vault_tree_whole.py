"""`GET /api/vault/tree`: the whole tree, with no parameter (D575). The tree is pinned (keys, their order and every value of a small world); a run block lists every note its
run has, in the tree's own order (newest first, a struck row last), however long the run is (up to the corpus cap, which folds the OLDEST notes of the whole vault and says so
in `truncated`); and the per-run page read that used to hang off `?run=&offset=&limit=` is gone: those query parameters are not read, so a request that still carries them
gets the tree, and the route declares none. Every URL asserted is the whole path and query string."""
import json
import os

import pytest
from fastapi.testclient import TestClient
from orchestrator.test_projects_adopt import BASE, make_app
from orchestrator.vault_rig import NOW, add_task, make_run, seed_org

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
    # Three rows of a run, one of each kind: a document of a type the engine still lists (`website`: a type and its label), a document of the deleted PRD type that the run's own
    # artifacts.json still records (D591: the type is kept, the label came from the deleted types.json entry, so the row has no `type_label` key), and a file of no type.
    make_run(data, "web", RUN, {"pages.md": "# Pages\n", "prd.md": "# PRD\n", "artifacts/plan.md": "# Plan\n"},
             artifacts=[{"file": "pages.md", "type": "website", "kind": "type", "name": "Website"}, {"file": "prd.md", "type": "prd", "kind": "type"}])      # D780: a row's name is its label
    stamped(data, RUN, ["prd.md", "pages.md", "artifacts/plan.md"])
    raw = client.get(TREE)
    assert raw.status_code == 200
    got = json.loads(raw.text, object_pairs_hook=lambda pairs: pairs)                   # (key, value) lists: the ORDER of keys is part of the pin
    assert [k for k, _ in got] == ["departments", "unfiled", "library", "notes", "transcripts", "doc_rows", "truncated", "generated_at"]
    tree = body(client.get(TREE))
    assert isinstance(tree.pop("generated_at"), int)
    web_run = tree["departments"][0]["runs"][0]
    assert list(web_run) == ["id", "title", "status", "task_id", "mtime", "count", "docs"] and list(tree["departments"][0]) == ["ref", "name", "count", "runs"]
    assert list(web_run["docs"][1]) == ["path", "title", "label", "name", "mtime", "missing", "kind", "type", "type_label", "dept", "run"]
    assert list(web_run["docs"][2]) == ["path", "title", "label", "name", "mtime", "missing", "kind", "type", "dept", "run"], "no `type_label` key where there is no label"
    assert tree == {
        "departments": [
            {"ref": "web", "name": "Web", "count": 3, "runs": [{
                "id": RUN, "title": "Build it", "status": "done", "task_id": "t-1", "mtime": web_run["mtime"], "count": 3, "docs": [
                    {"path": f"departments/web/runs/{RUN}/artifacts/plan.md", "title": "Plan", "label": "Plan", "name": "plan", "mtime": 1_793_000_002, "missing": False,
                     "kind": "artifact", "dept": "web", "run": RUN},
                    {"path": f"departments/web/runs/{RUN}/pages.md", "title": "Pages", "label": "Pages", "name": "pages", "mtime": 1_793_000_001, "missing": False,
                     "kind": "artifact", "type": "website", "type_label": "Website", "dept": "web", "run": RUN},
                    {"path": f"departments/web/runs/{RUN}/prd.md", "title": "PRD", "label": "PRD", "name": "prd", "mtime": 1_793_000_000, "missing": False,
                     "kind": "artifact", "type": "prd", "dept": "web", "run": RUN}]}]},
            {"ref": "sales", "name": "Sales", "count": 0, "runs": []}],
        "unfiled": [], "library": {"templates": [], "skills": []}, "notes": [], "transcripts": [],
        "doc_rows": 3, "truncated": False}


# ---- a run block is the whole run -------------------------------------------------------------------------------------------------------------------
def test_a_run_of_six_hundred_and_thirty_documents_is_listed_whole_in_one_tree_in_the_trees_order(world):
    client, data = world
    make_run(data, "web", RUN, {f"top{i:02d}.md": f"# Top {i:02d}\n" for i in range(30)} | {f"artifacts/a{i:03d}.md": f"# Art {i:03d}\n" for i in range(600)})
    tree = body(client.get(TREE))
    block = next(r for d in tree["departments"] for r in d["runs"] if r["id"] == RUN)
    paths = [d["path"] for d in block["docs"]]
    assert block["count"] == 630 and len(paths) == 630 and len(set(paths)) == 630, "the block carries every note of the run, once"
    assert tree["doc_rows"] == 630 and tree["truncated"] is False
    assert list(block) == ["id", "title", "status", "task_id", "mtime", "count", "docs"], "no `total`, `offset` or `limit`: a block is never a page"


def test_a_struck_row_is_the_last_row_and_never_counted(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n", "hld.md": "# HLD\n"},
             artifacts=[{"file": "prd.md", "type": "prd", "kind": "type"}, {"file": "hld.md", "type": "hld", "kind": "type"}, {"file": "gone.md", "type": "lld", "kind": "type"}])
    tree = body(client.get(TREE))
    block = next(r for d in tree["departments"] for r in d["runs"] if r["id"] == RUN)
    assert (block["count"], len(block["docs"])) == (2, 3)
    assert block["docs"][-1]["path"].endswith("/gone.md") and block["docs"][-1]["missing"] is True and block["docs"][-1]["mtime"] is None


def test_the_corpus_cap_folds_the_tree_and_says_so_it_is_the_only_cut(world):
    client, data = world
    make_run(data, "web", RUN, {f"d{i}.md": f"# D{i}\n" for i in range(8)})
    client.app.state.vault.cap = 5
    tree = body(client.get(TREE))
    assert tree["truncated"] is True and len(run_docs(tree)) == 5 and tree["doc_rows"] == 5


# ---- the per-run page read is gone (D575) -------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("query", [f"run=run:web/{RUN}", f"run=run:web/{RUN}&offset=1&limit=2", "offset=0", "limit=10", "limit=0&offset=-1", "run=nowhere"])
def test_the_old_run_page_parameters_are_not_read_the_request_gets_the_whole_tree(world, query):
    client, data = world
    make_run(data, "web", RUN, {f"d{i}.md": f"# D{i}\n" for i in range(5)})
    plain = body(client.get(TREE))
    asked = body(client.get(f"{TREE}?{query}"))
    assert len(run_docs(asked)) == 5
    assert {**asked, "generated_at": 0} == {**plain, "generated_at": 0}


def test_the_route_declares_no_parameter(world):
    client, _ = world
    operation = client.app.openapi()["paths"][TREE]["get"]
    assert operation.get("parameters", []) == []


def test_the_route_still_writes_nothing_and_takes_no_other_method(world):
    client, data = world
    make_run(data, "web", RUN, {"prd.md": "# PRD\n"})
    before = sorted(str(p) for p in data.rglob("*") if p.is_file())
    body(client.get(TREE))
    for method in ("POST", "PUT", "PATCH", "DELETE"):
        assert client.request(method, TREE, json={}).status_code in (404, 405)
    assert sorted(str(p) for p in data.rglob("*") if p.is_file()) == before
