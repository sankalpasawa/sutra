"""The Work list, tags and "How did it go?" (DV-2, SUTRA_WORK_V1): with the switch off nothing of it exists (no route, no table read); with it on one list holds tasks and, with the nodes, projects; tags are
the owner's plain words and refuse a secret; the summary is computed by code from rows and says in plain words what a project cost and where it got stuck."""
import json

import pytest
from fastapi.testclient import TestClient
from orchestrator.projects_rig import PRig  # noqa: F401
from orchestrator.test_projects_adopt import BASE, HEADERS, make_app

from sutra_app.orchestrator.diagnostics import DiagnosticsReader
from sutra_app.orchestrator.errors import AppError, NotFound
from sutra_app.orchestrator.work import TAG_MAX, TAGS_PER_ITEM, WorkService, clean_tags

T0 = 1793786400


@pytest.fixture
def rig(db, settings, clock, events):
    return PRig(db, settings, clock, events, max_runs=6, max_live=12)


def service(rig, projects=False):
    return WorkService(rig.t.db, redact=lambda text: text.replace("hunter2hunter2", "[redacted]"), projects=projects)


# ---- the switch off ---------------------------------------------------------------------------------------------------------------------
def test_with_the_switch_off_there_is_no_work_route_before_or_after_the_token(tmp_path):
    app, _connector = make_app(tmp_path)
    paths = {getattr(route, "path", "") for route in app.routes}
    assert not [p for p in paths if p.startswith("/api/work") or p.endswith("/summary") or p == "/work"]                      # the routes do not exist: the route table is what it was
    with TestClient(app, base_url=BASE) as client:
        for method, url in (("get", "/api/work"), ("get", "/api/work/count"), ("get", "/api/work/tags"), ("get", "/api/projects/prj_000000000000/summary"), ("get", "/work")):
            assert getattr(client, method)(url).status_code == 404, url
        for headers in ({}, HEADERS):
            assert client.put("/api/work/task/tsk_000000000001/tags", json={"tags": ["x"]}, headers=headers).status_code == 404      # 404 for everybody, token or none
        assert app.state.services.db.conn().execute("SELECT count(*) FROM work_tags").fetchone()[0] == 0


# ---- tags ---------------------------------------------------------------------------------------------------------------------------
def test_a_tag_is_a_plain_lower_case_word_and_anything_else_is_refused_in_plain_words():
    assert clean_tags(["  Cafe  Menu ", "weekly", "cafe menu"]) == ["cafe menu", "weekly"]                                    # case folded, spaces collapsed, no duplicate, sorted
    for bad in (["x" * (TAG_MAX + 1)], [""], ["   "], ["bad/tag"], ["<b>"], ["tag!"], [5], "nope", [["x"]], [str(i) for i in range(TAGS_PER_ITEM + 1)]):
        with pytest.raises(AppError) as refused:
            clean_tags(bad)
        assert refused.value.code == "validation" and refused.value.message
    with pytest.raises(AppError) as secret:
        clean_tags(["hunter2hunter2"], redact=lambda text: text.replace("hunter2hunter2", "[redacted]"))
    assert "key, a token or a password" in secret.value.message and "hunter2" not in secret.value.message             # never echoed
    with pytest.raises(AppError):
        clean_tags(["ghp_" + "a" * 36])                                                                                  # the shape of a credential is refused too


def test_tags_are_replaced_as_a_set_and_only_for_an_item_that_exists(rig):
    task = rig.t.new("web", "A page for my cafe").id
    work = service(rig)
    assert work.set_tags("task", task, ["cafe", "weekly"]) == ["cafe", "weekly"]
    assert work.set_tags("task", task, ["cafe"]) == ["cafe"] and [t["tag"] for t in work.all_tags()] == ["cafe"]
    assert work.set_tags("task", task, []) == [] and work.all_tags() == []
    with pytest.raises(NotFound):
        work.set_tags("task", "tsk_000000000999", ["x"])
    with pytest.raises(NotFound):
        work.set_tags("project", "prj_000000000999", ["x"])                                                               # projects only with the nodes on
    with pytest.raises(NotFound):
        work.set_tags("chat", task, ["x"])


# ---- the list -----------------------------------------------------------------------------------------------------------------------
def test_the_list_is_newest_first_and_filters_by_tag_words_and_status(rig):
    first = rig.t.new("web", "Write the menu for my cafe").id
    rig.sql("UPDATE tasks SET created_at = ? WHERE id = ?", T0 - 500, first)
    second = rig.t.new("sales", "Quote for the wedding").id
    work = service(rig)
    work.set_tags("task", first, ["cafe"])
    assert [i["id"] for i in work.items()] == [second, first]
    assert [i["id"] for i in work.items(tag="Cafe")] == [first] and work.items(tag="nothing") == []
    assert [i["id"] for i in work.items(q="MENU cafe")] == [first] and [i["id"] for i in work.items(q="wedding")] == [second] and work.items(q="menu wedding") == []
    assert [i["id"] for i in work.items(status="queued")] == [second, first] and work.items(status="done") == []
    row = work.items(q="menu")[0]
    assert row["kind"] == "task" and row["status_word"] and row["tags"] == ["cafe"] and row["link"].startswith("/d/") and row["created_at"].endswith("Z")
    assert len(work.items(limit=1)) == 1 and work.items(limit=1, offset=1)[0]["id"] == first and work.items(offset=5) == []


def test_a_row_says_what_was_asked_and_cost_and_the_figures_count_every_state(rig):
    first = rig.t.new("web", "Write the menu for my cafe").id
    rig.sql("UPDATE tasks SET created_at = ?, started_at = ?, ended_at = ?, status = 'done_with_open_items' WHERE id = ?", T0 - 500, T0 - 480, T0 - 60, first)
    second = rig.t.new("sales", "Quote for the wedding").id
    rig.sql("UPDATE tasks SET status = 'crashed' WHERE id = ?", second)
    for provider, usd in (("claude", 0.25), ("claude", 0.5), ("codex", None), ("stub", 9.0)):                                 # a call with no price adds nothing, a stub call is no cost
        rig.sql("INSERT INTO usage_ledger(at, provider, purpose, task_id, usd) VALUES (?, ?, 'agent_turn', ?, ?)", T0, provider, first, usd)
    work = service(rig)
    done, crashed = work.items(state="done")[0], work.items(state="stopped")[0]
    assert (done["id"], done["usd"]) == (first, 0.75) and done["request"].startswith("Write the menu") and done["started_at"] < done["ended_at"]
    assert crashed["id"] == second and crashed["usd"] is None and work.items(state="live") == []
    figures = work.totals()
    assert figures["states"] == {"live": 0, "ask": 0, "done": 1, "stopped": 1} and figures["usd"] == 0.75 and figures["since"] == done["created_at"]
    assert work.totals(q="wedding")["states"]["stopped"] == 1 and work.totals(q="wedding")["usd"] == 0 and work.totals(q="nothing") == {"states": {"live": 0, "ask": 0, "done": 0, "stopped": 0}, "usd": 0, "since": None}


def test_the_search_finds_a_piece_of_work_by_its_team_and_by_its_tags(rig):
    task = rig.t.new("web", "Write the menu").id
    work = service(rig)
    work.set_tags("task", task, ["weekly"])
    team = work.items()[0]["team"]
    assert [i["id"] for i in work.items(q=team.upper())] == [task] and [i["id"] for i in work.items(q="weekly menu")] == [task]


def test_a_step_of_a_project_is_listed_under_its_project_not_on_its_own_and_projects_need_the_nodes(rig):
    plain = rig.t.new("ops", "A plain task").id
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="Cafe site")
    off, on = service(rig, projects=False), service(rig, projects=True)
    assert {i["id"] for i in on.items()} == {plain, reservation.project_id}
    project = [i for i in on.items() if i["kind"] == "project"][0]
    assert project["title"] == "Cafe site" and project["link"] == f"/p/{reservation.project_id}" and project["status_word"]
    assert reservation.project_id not in {i["id"] for i in off.items()}
    on.set_tags("project", reservation.project_id, ["cafe"])
    assert [i["id"] for i in on.items(tag="cafe")] == [reservation.project_id]


# ---- how did it go ------------------------------------------------------------------------------------------------------------------
def test_the_summary_says_what_it_used_what_was_tried_again_what_was_asked_and_where_it_got_stuck(rig):
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="Cafe site")
    pid = reservation.project_id
    rig.sql("UPDATE projects SET caps_json = json_set(caps_json, '$.retries', 1)")
    rig.start()
    rig.go(tasks["a1"])
    for _ in range(3):
        rig.sql("INSERT INTO usage_ledger(at, provider, purpose, task_id, usd) VALUES (?, 'claude', 'agent_turn', ?, 0.2)", T0, tasks["a1"])
    rig.finish(tasks["a1"], status="crashed", outcome="it crashed", handoff=False)                                         # tried again once
    summary = service(rig, projects=True).summary(pid)
    assert summary["calls"] == 3 and summary["usd"] == pytest.approx(0.6) and summary["retries"] == 1
    assert summary["lines"][0] == "It is still going." and "It used 3 credits and about $0.60" in summary["lines"][1]
    assert any("a1 was tried again after a failure (1 extra try)" in line for line in summary["lines"])
    names = {s["name"]: s for s in summary["steps"]}                                                                       # a step is named by its task's title (here the rig gives the ref)
    assert names["a1"]["tries"] == 2 and names["a1"]["calls"] == 3 and names["a2"]["calls"] == 0 and names["a2"]["usd"] is None and names["a1"]["usd"] == pytest.approx(0.6)
    assert names["a1"]["state_word"] and names["a2"]["state_word"] == "Waiting for another step" or names["a2"]["state_word"]      # node states have owner words from the server
    assert summary["minutes"] is not None                                                                                  # after a retry the first attempt's start still counts


def test_the_summary_of_an_ended_project_names_the_question_the_notice_and_the_reason(rig):
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="Cafe site", needs={"a2": ("github",)})
    pid = reservation.project_id
    [asked] = rig.store.approvals(pid, status="open")
    rig.t.run(rig.projects.answer(pid, asked.id, "deny"))                                                                  # a no to one step's question
    with rig.t.db.tx() as tx:
        rig.store.audit(tx, actor="conductor", action="scope.unchecked", project_id=pid, decision="n/a", reason="git could not say")
    rig.t.run(rig.projects.stop(pid))
    summary = service(rig, projects=True).summary(pid)
    lines = " | ".join(summary["lines"])
    assert summary["status"] == "stopped" and summary["questions"] == 1 and summary["scope_notices"] == 1
    assert "It stopped." in lines and "You were asked 1 question." in lines and "Sutra could not check which files a step changed (1 time)." in lines and "Why:" in lines
    assert not any(word in lines.lower() for word in ("node", "lease", "tier", "grant", "ledger", "ceiling"))
    with pytest.raises(NotFound):
        service(rig, projects=False).summary(pid)                                                                          # without the nodes there are no projects
    with pytest.raises(NotFound):
        service(rig, projects=True).summary("prj_000000000999")


# ---- the routes with the switch on ----------------------------------------------------------------------------------------------------
def test_with_the_switch_on_the_routes_answer_a_write_needs_the_token_and_a_bad_body_is_refused(tmp_path):
    from orchestrator.test_project_page_route import one_project
    app, connector = make_app(tmp_path, work_v1=True)
    client = one_project(app, connector)                                                                                 # a request that made two ordinary tasks (the nodes are off)
    try:
        items = client.get("/api/work").json()
        assert len(items) == 2 and all(i["kind"] == "task" and i["tags"] == [] for i in items)
        task = items[0]["id"]
        assert client.put(f"/api/work/task/{task}/tags", json={"tags": ["cafe"]}).status_code == 401
        assert client.put(f"/api/work/task/{task}/tags", json={"tags": ["cafe"], "extra": 1}, headers=HEADERS).status_code == 422
        assert client.put(f"/api/work/task/{task}/tags", json={"tags": ["bad/tag"]}, headers=HEADERS).status_code == 422
        assert client.put(f"/api/work/chat/{task}/tags", json={"tags": ["x"]}, headers=HEADERS).status_code == 422
        assert client.put("/api/work/task/tsk_000000000999/tags", json={"tags": ["x"]}, headers=HEADERS).status_code == 404
        assert client.put(f"/api/work/task/{task}/tags", json={"tags": ["Cafe", "weekly"]}, headers=HEADERS).json() == {"tags": ["cafe", "weekly"]}
        assert [i["id"] for i in client.get("/api/work?tag=cafe").json()] == [task] and client.get("/api/work/tags").json() == [{"tag": "cafe", "count": 1}, {"tag": "weekly", "count": 1}]
        assert client.get("/api/work?q=zzzz").json() == [] and client.get("/api/work?limit=0").status_code == 422
        assert client.get("/api/projects/prj_000000000001/summary").status_code == 404                                       # needs the nodes too
    finally:
        client.__exit__(None, None, None)


def test_the_work_page_exists_only_with_the_switch_on_and_every_file_it_names_is_served(tmp_path):
    import re
    off, _c = make_app(tmp_path / "off")
    with TestClient(off, base_url=BASE) as client:
        assert client.get("/work").status_code == 404
        home = client.get("/")
        assert "/work" not in home.text and "work_page" not in home.text
    on, _c = make_app(tmp_path / "on", work_v1=True)
    with TestClient(on, base_url=BASE) as client:
        page = client.get("/work")
        assert page.status_code == 200 and 'id="work-root"' in page.text and '"page":"work"' in page.text and "<!--SUTRA-BOOT-->" not in page.text
        assert client.head("/work").status_code == 200
        for name in re.findall(r'(?:src|href)="(/ui/[^"]+)"', page.text):
            assert client.get(name).status_code == 200, name


# ---- review findings ---------------------------------------------------------------------------------------------------------------------
def test_every_attempt_of_a_retried_step_is_under_its_project_not_listed_on_its_own(rig):                         # review 1
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="Cafe site")
    rig.start()
    rig.go(tasks["a1"])
    rig.finish(tasks["a1"], status="crashed", outcome="it crashed", handoff=False)                                         # the first attempt ends and a second is made
    new = rig.sql("SELECT task_id FROM agent_nodes WHERE plan_ref = 'a1'").fetchone()[0]
    assert new != tasks["a1"] and rig.t.status(tasks["a1"]) == "crashed"
    work = service(rig, projects=True)
    assert [i["kind"] for i in work.items()] == ["project"]                                                                # no "a1 - Did not finish" next to the project
    assert work.items(status="crashed") == [] and work.items(q="a1") == []
    assert {i["kind"] for i in service(rig, projects=False).items()} == {"task"}                                           # without the nodes there are no projects: the tasks are what there is


def test_a_secret_in_capitals_is_refused_as_typed_and_nothing_is_echoed_back():                                          # review 3
    for secret in ("AKIAIOSFODNN7EXAMPLE", "password=hunter2hunter2", "ghp_" + "A" * 36):
        with pytest.raises(AppError) as refused:
            clean_tags([secret])
        assert refused.value.code == "validation" and secret not in refused.value.message and secret.lower() not in refused.value.message.lower()
    with pytest.raises(AppError) as plain:
        clean_tags(["bad/tag with 'quotes'"])
    assert "bad/tag" not in plain.value.message and "1 to 30 letters" in plain.value.message                              # a tag that is only badly spelled is not repeated either
    assert clean_tags(["Café", "CAFE 2"]) == ["cafe 2", "café"]                                                            # capitals and accents in an ordinary word are fine


def test_a_tag_with_a_hidden_character_is_refused_and_one_with_a_joiner_for_a_language_is_not():                          # review 4
    for hidden in ("ca\u200bfe", "ca\u202efe", "cafe\U000e0041", "cafe\ue000", "\u2060cafe", "cafe\ufeff"):
        with pytest.raises(AppError) as refused:
            clean_tags([hidden])
        assert "hidden character" in refused.value.message
    assert clean_tags(["ca\u200dfe"]) == ["ca\u200dfe"]                                                                    # the joiner some languages and emoji need is kept


def test_the_list_is_filtered_and_paged_by_the_database_and_its_limit_is_a_page(rig):                                   # review 10, 11
    for i in range(7):
        rig.sql("INSERT INTO usage_ledger(at, provider, purpose, task_id, usd) SELECT ?, 'claude', 'x', id, 0.1 FROM tasks LIMIT 0", T0)
        task = rig.t.new("web", f"Write note number {i} about the 100% real menu_v2")
        rig.sql("UPDATE tasks SET created_at = ? WHERE id = ?", T0 - i * 10, task.id)
    work = service(rig)
    assert [i["title"] for i in work.items(limit=3)] and len(work.items(limit=3)) == 3 and len(work.items(limit=3, offset=3)) == 3 and len(work.items(limit=3, offset=6)) == 1
    assert len(work.items(q="100% real")) == 7 and work.items(q="100%x") == [] and len(work.items(q="menu_v2")) == 7 and work.items(q="menu_v3") == []        # % and _ are letters, not patterns
    assert len(work.items(q="NOTE number 3")) == 1
    # review W1: two rows that match ONLY if `%` or `_` were read as a pattern ("100 percent" fits `100%`, "menuXv2" fits `menu_v2`); with the escaping gone the counts below are 8, not 7
    for i, title in enumerate(("About the 100 percent plan", "The menuXv2 page")):
        rig.sql("UPDATE tasks SET created_at = ? WHERE id = ?", T0 - 100 - i, rig.t.new("web", title).id)
    assert len(work.items(q="100%")) == 7 and work.count(q="100%") == 7 and len(work.items(q="menu_v2")) == 7 and work.count(q="menu_v2") == 7
    assert [i["title"] for i in work.items(q="100 percent")] == ["About the 100 percent plan"] and [i["title"] for i in work.items(q="menuXv2")] == ["The menuXv2 page"]


def test_the_search_ignores_case_for_every_letter_not_only_ascii_ones(rig):                                              # review 1: SQLite lower() and LIKE fold ASCII only
    titles = ("\u00c9cole menu site", "ecole plain", "Z\u00fcrich caf\u00e9", "\u00dcn\u00efcode", "Stra\u00dfe plan", "\u0130stanbul trip")
    for i, title in enumerate(titles):
        rig.sql("UPDATE tasks SET created_at = ? WHERE id = ?", T0 - i, rig.t.new("web", title).id)
    work = service(rig)
    titled = lambda q: [i["title"] for i in work.items(q=q)]                                                                # noqa: E731
    for typed in ("\u00c9cole", "\u00e9cole", "\u00c9COLE", "\u00e9COLE"):
        assert titled(typed) == ["\u00c9cole menu site"] and work.count(q=typed) == 1, typed
    for typed in ("\u00dcn\u00ef", "\u00fcn\u00ef", "\u00dcN\u00cf"):
        assert titled(typed) == ["\u00dcn\u00efcode"] and work.count(q=typed) == 1, typed
    assert titled("Z\u00dcRICH") == ["Z\u00fcrich caf\u00e9"] and titled("CAF\u00c9") == ["Z\u00fcrich caf\u00e9"] and titled("ecole") == ["ecole plain"]
    assert titled("STRASSE") == ["Stra\u00dfe plan"] and titled("stra\u00dfe") == ["Stra\u00dfe plan"]                          # the full case fold: a sharp s is "ss"
    assert titled("\u00e9cole menu") == ["\u00c9cole menu site"] and work.count(q="\u00e9cole zzz") == 0                  # every word must match, in any case
    rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="\u00c9cole portal", request_id="req-7")                                       # a project is found by the same rule (its title is folded in the other query)
    with_projects = service(rig, projects=True)
    assert sorted(i["title"] for i in with_projects.items(q="\u00e9COLE")) == ["\u00c9cole menu site", "\u00c9cole portal"] and with_projects.count(q="\u00e9COLE") == 2


def test_home_gets_a_row_for_a_page_only_while_its_switch_is_on_and_with_both_off_it_is_the_file_as_it_was(tmp_path):          # architect ruling (DV-2b)
    import re
    bodies = {}
    for name, flags in (("off", {}), ("work", {"work_v1": True}), ("recipes", {"recipes_v1": True}), ("both", {"work_v1": True, "recipes_v1": True})):
        app, _c = make_app(tmp_path / name, **flags)
        with TestClient(app, base_url=BASE) as client:
            bodies[name] = client.get("/").text
    row = lambda ident: re.search(rf'\n    <a class="railteam" href="/[a-z]+" id="{ident}">.*?</a>', bodies["both"])                    # noqa: E731
    assert "/work" not in bodies["off"] and "/recipes" not in bodies["off"]
    assert 'id="gowork"' in bodies["work"] and 'id="gorecipes"' not in bodies["work"] and 'id="gorecipes"' in bodies["recipes"] and 'id="gowork"' not in bodies["recipes"]
    stripped = bodies["both"]
    for ident in ("gowork", "gorecipes"):
        stripped = stripped.replace(row(ident).group(0), "")
    assert stripped == bodies["off"]                                                                                           # take the two rows away and the page is byte for byte the flag-off page
    assert '<span class="rtname">Work</span>' in bodies["both"] and '<span class="rtname">Recipes</span>' in bodies["both"]


# ---- the Work list is paged on the server: the count (GET /api/work/count) and the team (`dept`) a task row carries (F10-WORK-BE; D547) ----
TASK_KEYS = {"kind", "id", "title", "request", "status", "status_word", "team", "dept", "archived", "deleted", "created_at", "started_at", "ended_at", "minutes", "usd", "open_points", "tags", "link"}
PROJECT_KEYS = TASK_KEYS - {"dept", "archived", "deleted"}


def all_pages(work, size=2, **filters):
    """Every row of the list, read page by page the way a client with a page size does."""
    rows, offset = [], 0
    while True:
        page = work.items(limit=size, offset=offset, **filters)
        rows += page
        if len(page) < size:
            return rows
        offset += size


def pizza_world(rig):
    """Three plain tasks and two projects (each with two steps that are NOT listed on their own); some tagged, some done."""
    order = rig.t.new("web", "Order pizza for the team").id
    oven = rig.t.new("sales", "Pizza oven quote").id
    note = rig.t.new("ops", "Write the weekly note").id
    rig.sql("UPDATE tasks SET status = 'done' WHERE id = ?", order)
    pizza, _t = rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="Pizza site", request_id="req-1")
    cafe, _t = rig.request([("b1", "web", []), ("b2", "sales", ["b1"])], title="Cafe site", request_id="req-2")
    rig.sql("UPDATE projects SET status = 'done' WHERE id = ?", pizza.project_id)
    work = service(rig, projects=True)
    for kind, item, tags in (("task", order, ["ops"]), ("task", oven, ["ops"]), ("task", note, ["cafe"]), ("project", pizza.project_id, ["ops"])):
        work.set_tags(kind, item, tags)
    return work


def test_the_count_is_the_number_of_rows_over_all_pages_for_every_filter_and_leaves_out_the_steps_of_a_project(rig):
    work = pizza_world(rig)
    expected = ({}, 5), ({"tag": "ops"}, 3), ({"q": "pizza"}, 3), ({"status": "done"}, 2), ({"tag": "ops", "q": "pizza", "status": "done"}, 2), ({"tag": "nothing"}, 0)
    for filters, total in expected:
        assert work.count(**filters) == total == len(all_pages(work, **filters)), filters                                  # the exact number AND what the pages add up to
    assert {i["kind"] for i in all_pages(work)} == {"task", "project"} and work.count(q="a1") == 0                         # the steps (a1, b1, ...) are under their projects, not counted on their own
    assert service(rig, projects=False).count() == len(service(rig, projects=False).items()) == 3 + 4                         # nodes off: no projects, and every step is a task of its own


def test_with_the_switch_on_the_count_route_equals_the_pages_of_the_list_and_ignores_a_page(tmp_path):
    from orchestrator.test_project_page_route import one_project
    app, connector = make_app(tmp_path, work_v1=True, nodes_v1=True)
    client = one_project(app, connector)                                                                                 # one project; its two steps are under it
    try:
        def pages(query=""):
            rows, offset = [], 0
            while True:
                page = client.get(f"/api/work?limit=200&offset={offset}{query}").json()
                rows += page
                if len(page) < 200:
                    return rows
                offset += 200
        total = client.get("/api/work/count")
        assert total.status_code == 200 and total.json()["total"] == 1 and len(pages()) == 1 and pages()[0]["kind"] == "project"
        assert client.get("/api/work/count?status=zzz").json()["total"] == 0 and client.get("/api/work/count?tag=x&q=page&status=planning").json()["total"] == 0
        assert client.get("/api/work/count?limit=1&offset=5").json()["total"] == 1                                      # a count has no page: limit and offset are never applied
        assert client.get("/api/work/count?q=" + "x" * 201).status_code == 422                                               # the same bounds as the list
    finally:
        client.__exit__(None, None, None)
    plain, connector = make_app(tmp_path / "plain", work_v1=True)
    client = one_project(plain, connector)                                                                               # the nodes off: the same request is two ordinary tasks
    try:
        listed = client.get("/api/work?limit=200&offset=0").json()
        assert len(listed) == 2 and client.get("/api/work/count").json()["total"] == 2
        assert sum(client.get("/api/work/count").json()["states"].values()) == 2 and client.get("/api/work?state=zzz").status_code == 422      # the two go on while the page asks: which state each has is in the tests of the service
        assert client.get("/api/work/count?limit=1").json()["total"] == 2 and client.get("/api/work/count?limit=1&offset=1").json()["total"] == 2      # a limit under the total is not applied
    finally:
        client.__exit__(None, None, None)


def test_a_task_row_names_its_team_by_id_beside_its_name_and_a_project_row_has_no_team_id(rig):
    task = rig.t.new("web", "Order pizza").id
    rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="Pizza site")
    by_kind = {r["kind"]: r for r in service(rig, projects=True).items()}
    assert set(by_kind["task"]) == TASK_KEYS and by_kind["task"]["dept"] == "web" and by_kind["task"]["archived"] is False and by_kind["task"]["deleted"] is False
    assert set(by_kind["project"]) == PROJECT_KEYS and by_kind["project"]["team"] == ""
    only_tasks = service(rig, projects=False).items(q="order")
    assert [r["id"] for r in only_tasks] == [task] and set(only_tasks[0]) == TASK_KEYS
    assert only_tasks[0]["dept"] == "web" and only_tasks[0]["link"] == "/d/web/" and only_tasks[0]["team"]
    with rig.t.db.tx() as tx:
        tx.conn.execute("UPDATE departments SET hidden_at = 1 WHERE id = 'web'")
    assert service(rig, projects=False).items(q="order")[0]["deleted"] is True                                            # D896: the page offers no way into a deleted project


# ---- D611: the minutes of a project that has not ended are measured to now ---------------------------------------------------------------
class At:
    """A clock that says what the test says."""

    def __init__(self, now):
        self.at = now

    def time(self):
        return float(self.at)

    def now(self):
        return self.at


def timed(rig, *, audit_span):
    """A two-step project, started: its first task is made to have started `audit_span` seconds before the newest audit row (the audit is append-only, so the start moves, not the row). Returns the project and that start."""
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="Cafe site")
    rig.start()
    rig.go(tasks["a1"])
    newest = rig.sql("SELECT MAX(at) FROM node_audit WHERE project_id = ?", reservation.project_id).fetchone()[0]
    rig.sql("UPDATE tasks SET started_at = ?", newest - audit_span)
    return reservation.project_id, newest - audit_span


def test_a_project_has_one_cost_and_one_time_on_work_and_on_its_own_page(rig):                                         # D896: the planner's call was missing on Work, and its time was the clock on the wall
    reservation, tasks = rig.request([("a1", "web", []), ("a2", "sales", ["a1"])], title="Cafe site")
    pid = reservation.project_id
    rig.start()
    rig.go(tasks["a1"])
    began = rig.sql("SELECT started_at FROM tasks WHERE id = ?", tasks["a1"]).fetchone()[0]
    rig.sql("UPDATE tasks SET status = 'waiting_user' WHERE id = ?", tasks["a1"])
    rig.sql("INSERT INTO usage_ledger(at, provider, purpose, task_id, usd, seconds) VALUES (?, 'claude', 'agent_turn', ?, 0.2, 60)", began + 60, tasks["a1"])
    rig.sql("INSERT INTO usage_ledger(at, provider, purpose, usd, seconds, detail_json) SELECT ?, 'claude', 'agent_turn', 0.15, 20, json_object('agent_node', id) FROM agent_nodes WHERE project_id = ? LIMIT 1", began - 30, pid)
    rig.t.clock.advance(7200)                                                                                              # it waits for the owner for two hours
    work, page = WorkService(rig.t.db, projects=True, clock=rig.t.clock), rig.projects.snapshot(pid)
    (row,) = (i for i in work.items() if i["kind"] == "project")
    assert row["usd"] == page["spend"]["usd"] == work.totals()["usd"] == work.summary(pid)["usd"] == pytest.approx(0.35)
    assert row["minutes"] == page["minutes"] == 1.0


def used_line(summary):
    return next(line for line in summary["lines"] if line.startswith("It used"))


def test_a_project_that_has_not_ended_is_measured_to_now_and_says_so_far(rig):
    pid, start = timed(rig, audit_span=120)                                                                            # nothing was written after the second minute: the project waited for hours
    summary = WorkService(rig.t.db, projects=True, clock=At(start + 7200)).summary(pid)
    assert summary["minutes"] == 120
    assert "over about 120 minutes so far" in used_line(summary) and "to the end" not in used_line(summary)


def test_the_minutes_say_that_the_time_a_step_waited_for_the_owner_is_in_them(rig):                                     # D615 (3): the figure is the clock on the wall; the project's limit leaves the wait out, this does not
    pid, start = timed(rig, audit_span=120)
    line = used_line(WorkService(rig.t.db, projects=True, clock=At(start + 7200)).summary(pid))
    assert "(that includes any time the computer slept, Sutra was closed, or a step waited for your answer)" in line
    assert "is in that" not in line


def test_an_ended_project_keeps_its_end_and_its_old_words(rig):
    pid, start = timed(rig, audit_span=120)
    rig.sql("UPDATE projects SET status = 'done', ended_at = ? WHERE id = ?", start + 600, pid)
    summary = WorkService(rig.t.db, projects=True, clock=At(start + 99999)).summary(pid)
    assert summary["minutes"] == 10 and "over about 10 minutes from the first start to the end" in used_line(summary)


@pytest.mark.parametrize("status", ["done", "done_with_open_items", "stopped", "failed"])                                  # the statuses a project ends in (models.PROJECT_FINAL), named here on purpose
def test_a_final_project_with_no_end_time_does_not_grow_with_the_clock(rig, status):
    pid, start = timed(rig, audit_span=300)
    rig.sql("UPDATE projects SET status = ?, ended_at = NULL WHERE id = ?", status, pid)
    summary = WorkService(rig.t.db, projects=True, clock=At(start + 7200)).summary(pid)
    assert summary["minutes"] == 5 and "so far" not in used_line(summary) and "to the end" in used_line(summary)


def test_a_task_that_ended_with_points_open_says_how_many(rig, settings):
    task, run_id = rig.t.new("web", "A page for my cafe").id, "j2-20261201-100000-bbbb"
    home = rig.t.db.conn().execute("SELECT home_dir FROM departments WHERE id = 'web'").fetchone()[0]
    folder = settings.data_dir / home / "runs" / run_id
    folder.mkdir(parents=True)
    (folder / "summary.json").write_text(json.dumps({"run": run_id[3:], "done_when": [{"pass": False}, {"pass": True}, {"pass": None}, {"pass": False}, "x"]}), encoding="utf-8")
    work = WorkService(rig.t.db, data_dir=settings.data_dir)
    for status, points in (("done_with_open_items", 2), ("done", 0), ("stopped", 0)):
        rig.sql("UPDATE tasks SET status = ?, run_id = ? WHERE id = ?", status, run_id, task)
        assert work.items()[0]["open_points"] == points, status
    (folder / "summary.json").write_text("[]", encoding="utf-8")
    rig.sql("UPDATE tasks SET status = 'done_with_open_items' WHERE id = ?", task)
    assert work.items()[0]["open_points"] == 0


def test_the_time_of_a_task_is_the_time_at_work_without_the_waits(rig, settings):
    task, run_id = rig.t.new("web", "A page for my cafe").id, "j2-20261201-100000-bbbb"
    home = rig.t.db.conn().execute("SELECT home_dir FROM departments WHERE id = 'web'").fetchone()[0]
    work = WorkService(rig.t.db, data_dir=settings.data_dir)
    assert work.items()[0]["minutes"] is None                                                                            # not started: nothing written down
    rig.sql("UPDATE tasks SET status = 'done', run_id = ?, started_at = ?, ended_at = ? WHERE id = ?", run_id, T0, T0 + 2100, task)
    folder = settings.data_dir / home / "runs" / run_id
    folder.mkdir(parents=True)
    events = [{"t": "run.started", "at": "2026-12-01T10:00:00Z"}, {"t": "node", "fn": "identity", "status": "waiting_on_you", "at": "2026-12-01T10:01:00Z"},
              {"t": "node", "fn": "identity", "status": "working", "at": "2026-12-01T10:31:00Z"}, {"t": "run.ended", "at": "2026-12-01T10:35:00Z"}]
    (folder / "events.jsonl").write_text("\n".join(json.dumps(e) for e in events), encoding="utf-8")
    assert work.items()[0]["minutes"] == 5.0                                                                             # 35 minutes, 30 of them the owner's


# ---- the length and the cost of a task are those of its run report (D896) --------------------------------------------------------------
def test_work_says_the_same_length_and_the_same_amount_as_the_run_report(rig, settings):
    task, run_id = rig.t.new("web", "A page for my cafe").id, "j2-20261201-100000-aaaa"
    home = rig.t.db.conn().execute("SELECT home_dir FROM departments WHERE id = 'web'").fetchone()[0]
    with rig.t.db.tx() as tx:
        tx.conn.execute("UPDATE tasks SET status = 'crashed', run_id = ?, started_at = ?, ended_at = ? WHERE id = ?", (run_id, T0, T0 + 9000, task))
        tx.conn.execute("INSERT INTO usage_ledger(at, provider, purpose, task_id, usd) VALUES (?, 'claude', 'agent_turn', ?, 17.29)", (T0, task))
    folder = settings.data_dir / home / "runs" / run_id
    folder.mkdir(parents=True)
    events = [{"t": "run.started", "at": "2026-12-01T10:00:00Z"}, {"t": "usage", "at": "2026-12-01T10:05:00Z", "fn": "W-1", "usd": 17.29}, {"t": "usage", "at": "2026-12-01T10:09:00Z", "fn": "W-1", "ok": False},
              {"t": "heartbeat", "at": "2026-12-01T10:30:00Z"}]
    (folder / "events.jsonl").write_text("\n".join(json.dumps(e) for e in events), encoding="utf-8")
    (folder / "summary.json").write_text(json.dumps({"run": run_id[3:], "budget": {"usd": {"used": 19.29}}}), encoding="utf-8")
    work = WorkService(rig.t.db, data_dir=settings.data_dir)
    row = work.items()[0]
    report = DiagnosticsReader(rig.t.db, settings.data_dir).run(task)
    assert (row["started_at"], row["ended_at"], row["usd"]) == ("2026-12-01T10:00:00Z", "2026-12-01T10:30:00Z", 19.29)
    assert report["totals"]["wall_seconds"] == 1800 and report["totals"]["usd"] == row["usd"] == work.totals()["usd"]
    (folder / "summary.json").write_text(json.dumps({"run": "another-run", "budget": {"usd": {"used": 50.0}}}), encoding="utf-8")
    assert work.items()[0]["usd"] == 17.29                                                                                # the summary of an earlier run, copied in: not this run's
