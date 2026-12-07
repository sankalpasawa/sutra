"""`GET /api/decided` (Start's "Sutra decided N things for you"): what Decide for me answered for the owner across every project. It is off (404) with the nodes feature, it counts only the
rows the rule table wrote (not the owner's own answers, not other audit rows), it is newest first with the project's title, and `limit` is checked."""
from fastapi.testclient import TestClient
from orchestrator.test_projects_adopt import BASE, make_app

PROJECT_A = "prj_" + "a" * 12
PROJECT_B = "prj_" + "b" * 12
RULE = "decided_by rule:decide_for_me: tier: Read-only access, for this project only"


def add_project(services, project_id, title):
    with services.db.tx() as tx:
        tx.conn.execute("INSERT INTO projects(id, title, created_at) VALUES (?,?,?)", (project_id, title, 1))


def audit(services, **fields):
    store = services.projects.store
    with services.db.tx() as tx:
        return store.audit(tx, **{"actor": "gatekeeper", "action": "gate.decided", "tier": 3, "decision": "allow", **fields})


def test_off_the_route_does_not_exist(tmp_path):
    app, _connector = make_app(tmp_path)
    with TestClient(app, base_url=BASE) as client:
        assert client.get("/api/decided").status_code == 404


def test_only_the_rule_tables_answers_count_newest_first_with_the_project_title(tmp_path):
    app, _connector = make_app(tmp_path, nodes_v1=True)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        add_project(services, PROJECT_A, "Cafe site")
        add_project(services, PROJECT_B, "Hiring report")
        assert client.get("/api/decided").json() == {"total": 0, "rows": []}
        first = audit(services, project_id=PROJECT_A, reason=RULE)
        audit(services, project_id=PROJECT_A, actor="owner", reason="decided_by owner: allow_once")           # the owner's own answer: not Sutra's
        audit(services, project_id=PROJECT_A, action="grant.issued", reason=RULE)                              # not an answer
        last = audit(services, project_id=PROJECT_B, decision="deny", reason="decided_by rule:decide_for_me: scope_violation: set aside")
        got = client.get("/api/decided").json()
        assert got["total"] == 2
        assert [(r["seq"], r["project_id"], r["project_title"], r["decision"]) for r in got["rows"]] == [
            (last, PROJECT_B, "Hiring report", "deny"),
            (first, PROJECT_A, "Cafe site", "allow"),
        ]
        assert got["rows"][1]["reason"] == RULE and got["rows"][1]["at"].endswith("Z") and got["rows"][1]["action"] == "gate.decided"


def test_limit_cuts_the_rows_but_not_the_total_and_a_bad_limit_is_refused(tmp_path):
    app, _connector = make_app(tmp_path, nodes_v1=True)
    with TestClient(app, base_url=BASE) as client:
        services = app.state.services
        add_project(services, PROJECT_A, "Cafe site")
        seqs = [audit(services, project_id=PROJECT_A, reason=RULE) for _ in range(3)]
        got = client.get("/api/decided?limit=2").json()
        assert got["total"] == 3 and [r["seq"] for r in got["rows"]] == [seqs[2], seqs[1]]
        for bad in ("0", "101", "x"):
            assert client.get(f"/api/decided?limit={bad}").status_code == 422
