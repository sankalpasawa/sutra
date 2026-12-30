"""The Raw AI chat routes (`/api/calls`, `/api/agent-live`): Sutra's own debugger reads of a run's `calls.jsonl` and `agent_live.json`."""
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine import rawchat
from sutra_app.engine.api import mount
from sutra_app.orchestrator.redact import Redactor


def call(n, fn="identity", **more):
    rec = {"id": n, "fn": fn, "step": n, "cycle": 1, "t": f"10:00:{n:02d}", "seconds": 1.5, "model": "sonnet", "provider": "claude",
           "usd": 0.01 * n, "tokens": {"input": 100 * n, "output": 10 * n}, "chars": {"prompt": 30, "reply": 20},
           "inputs": {}, "reply": {"to": "user"}, "reason": "because", "system": f"SYSTEM {n}", "prompt": f"PROMPT {n} " + "x" * 400,
           "raw": f"RAW {n}"}
    rec.update(more)
    return json.dumps(rec)


@pytest.fixture
def api(fake_services):
    svc = fake_services
    svc.add_department("web")
    svc.add_department("sales")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    return svc, TestClient(app, raise_server_exceptions=False)


def test_the_list_has_every_call_in_order_with_previews_and_never_the_full_text(api):
    svc, client = api
    lines = [call(1), call(2, "W-1"), "torn {", call(3, "audit")]
    ref = svc.add_run("web", files={"calls.jsonl": "\n".join(lines) + "\n"})
    got = client.get(f"/api/calls?dept=web&run={ref.run_id}")
    assert got.status_code == 200
    body = got.json()
    assert body["total"] == 3 and body["matched"] == 3 and body["run"] == ref.run_id and body["mode"] == "saved"
    assert [c["id"] for c in body["calls"]] == [1, 2, 3] and [c["fn"] for c in body["calls"]] == ["identity", "W-1", "audit"]
    row = body["calls"][0]
    assert row["t"] == "10:00:01" and row["model"] == "sonnet" and row["tokens"] == {"input": 100, "output": 10}
    assert row["prompt_preview"].startswith("PROMPT 1") and len(row["prompt_preview"]) <= rawchat.PREVIEW_CHARS
    assert row["chars"]["prompt"] == len("PROMPT 1 ") + 400 and row["chars"]["system"] == len("SYSTEM 1")
    assert not {"system", "prompt", "raw", "inputs", "reply"} & set(row)
    full = client.get(f"/api/call?dept=web&run={ref.run_id}&id=2").json()           # the full text stays J2's /api/call
    assert full["raw"] == "RAW 2" and full["system"] == "SYSTEM 2"


def test_paging_is_capped_and_the_search_reads_the_full_text(api):
    svc, client = api
    ref = svc.add_run("web", files={"calls.jsonl": "\n".join(call(n, raw=f"RAW {n}" + (" needle" if n % 3 == 0 else "")) for n in range(1, 11)) + "\n"})
    page = client.get(f"/api/calls?dept=web&run={ref.run_id}&offset=4&limit=3").json()
    assert [c["id"] for c in page["calls"]] == [5, 6, 7] and page["total"] == 10
    huge = client.get(f"/api/calls?dept=web&run={ref.run_id}&limit=99999&offset=-5").json()
    assert huge["limit"] == rawchat.MAX_LIMIT and huge["offset"] == 0 and len(huge["calls"]) == 10
    found = client.get(f"/api/calls?dept=web&run={ref.run_id}&q=NEEDLE").json()
    assert [c["id"] for c in found["calls"]] == [3, 6, 9] and found["matched"] == 3 and found["total"] == 10


def test_the_newest_first_the_calls_of_one_function_and_what_the_run_cost(api):
    svc, client = api
    ref = svc.add_run("web", files={"calls.jsonl": "\n".join([call(1), call(2, "W-1"), call(3, "W-1", usd=None), call(4)]) + "\n"})
    read = lambda more: client.get(f"/api/calls?dept=web&run={ref.run_id}{more}").json()                 # noqa: E731
    body = read("&order=new&limit=3")
    assert [c["id"] for c in body["calls"]] == [4, 3, 2] and body["usd"] == 0.07
    assert body["fns"] == [{"fn": "identity", "calls": 2, "usd": 0.05, "unkept": 0}, {"fn": "W-1", "calls": 2, "usd": 0.02, "unkept": 0}]
    assert [c["id"] for c in read("&order=new&limit=3&offset=3")["calls"]] == [1] and read("&order=new&limit=3&offset=9")["calls"] == []
    mine = read("&fn=W-1&order=new")
    assert [c["id"] for c in mine["calls"]] == [3, 2] and mine["matched"] == 2 and mine["total"] == 4 and mine["usd"] == 0.07


def test_scope_rules_are_the_engine_routes_own(api):
    svc, client = api
    other = svc.add_run("sales", files={"calls.jsonl": call(1) + "\n"})
    assert client.get("/api/calls").status_code == 400
    assert client.get("/api/calls?dept=nope").status_code == 404
    assert client.get(f"/api/calls?dept=web&run={other.run_id}").status_code == 404       # another team's run
    assert client.get("/api/calls?dept=web&run=../../x").status_code == 404
    idle = client.get("/api/calls?dept=web").json()                                       # no run yet: an empty list
    assert idle["calls"] == [] and idle["total"] == 0 and idle["mode"] == "idle"
    assert client.get("/api/agent-live?dept=web").json()["agents"] == {}


def asked(run, n=None, fn="adaptation", **more):
    """One request of a run as `events.jsonl` holds it: `n` is the number of its row in `calls.jsonl`."""
    return json.dumps({"t": "usage", "at": "2026-12-20T10:00:00Z", "fn": fn, "provider": "claude", "model": "sonnet", "purpose": "agent_turn", "usd": 1.0, "tokens_in": 5,
                       "tokens_out": 2, "seconds": 3.0, "ok": True, "call_ref": f"{run}:{n}" if n else "r:12", **more})


def test_a_call_whose_words_were_not_kept_is_a_row_and_counts(api):
    svc, client = api
    run = "j2-20261220-100000-0001"
    events = [asked(run, 1, "identity", usd=0.01), asked(run, purpose="plan", usd=2.0), asked(run, 2, "W-1", ok=False, usd=0.5), asked(run, 2, "W-1", usd=0.02)]
    svc.add_run("web", run, files={"calls.jsonl": call(1) + "\n" + call(2, "W-1") + "\n" + call(3) + "\n", "events.jsonl": "\n".join(["{torn", *events]) + "\n"})
    read = lambda more="": client.get(f"/api/calls?dept=web&run={run}{more}").json()                 # noqa: E731
    body = read()
    assert (body["total"], body["unkept"], body["matched"], body["after"]) == (5, 2, 5, None)
    assert body["usd"] == round(0.01 + 2.0 + 0.5 + 0.02 + 0.03, 6), "a call without its event yet costs what its own row says"
    assert [(c["id"], c.get("ref"), c["kept"], c["fn"]) for c in body["calls"]] == [
        (1, None, True, "identity"), (None, "u1", False, "adaptation"), (None, "u2", False, "W-1"), (2, None, True, "W-1"), (3, None, True, "identity")]
    plan, broken = body["calls"][1:3]
    assert plan["ok"] is True and broken["ok"] is False and plan["usd"] == 2.0 and plan["tokens"] == {"input": 5, "output": 2} and len(plan["t"]) == 8
    assert [c.get("ref") or c["id"] for c in read("&order=new&limit=2&offset=1")["calls"]] == [2, "u2"]
    assert [c["ref"] for c in read("&fn=adaptation")["calls"]] == ["u1"] and {f["fn"]: (f["calls"], f["usd"], f["unkept"]) for f in body["fns"]} == {
        "identity": (2, 0.04, 0), "W-1": (2, 0.52, 1), "adaptation": (1, 2.0, 1)}
    assert [c["id"] for c in read("&q=prompt")["calls"]] == [1, 2, 3], "a word is found only where words were kept"


def test_a_run_whose_only_call_broke_off_has_that_call(api):
    svc, client = api
    run = "j2-20261220-100000-0002"
    svc.add_run("web", run, files={"events.jsonl": asked(run, 1, "identity", ok=False, usd=0.08, tokens_in=None, tokens_out=None) + "\n"})
    body = client.get(f"/api/calls?dept=web&run={run}").json()
    assert (body["total"], body["unkept"], body["usd"]) == (1, 1, 0.08) and body["calls"][0]["ok"] is False and body["calls"][0]["tokens"] is None


def test_the_calls_of_the_run_before_it_are_not_calls_of_this_run(api):
    svc, client = api
    run, before = "j2-20261220-110000-0003", "j2-20261220-100000-0001"
    started = json.dumps({"t": "run.started", "seed": "rehydrated"})
    svc.add_run("web", run, files={"calls.jsonl": "\n".join([call(1), call(2, "W-1"), call(5, "W-2"), call(6)]) + "\n", "task.json": {"seed_from": before},
                                   "events.jsonl": "\n".join([started, asked(run, 5, "W-2", usd=0.05), asked(run, 6, "identity", usd=0.06)]) + "\n"})
    body = client.get(f"/api/calls?dept=web&run={run}").json()
    assert [c["id"] for c in body["calls"]] == [5, 6] and body["total"] == 2 and body["usd"] == 0.11 and body["after"] == before
    assert client.get(f"/api/call?dept=web&run={run}&id=1").status_code == 200, "a call that a link names is still read"
    fresh = "j2-20261220-120000-0004"
    svc.add_run("web", fresh, files={"calls.jsonl": call(1) + "\n", "events.jsonl": started + "\n"})
    body = client.get(f"/api/calls?dept=web&run={fresh}").json()
    assert body["total"] == 0 and body["after"] == "", "it has made no call yet, and its record does not name the run before it"


@pytest.mark.parametrize("status", ["done", "running"])
def test_the_state_of_a_run_that_went_on_has_the_calls_of_the_runs_before_it_with_their_moment(api, status):
    svc, client = api
    first, second, third = "j2-20261218-100000-0001", "j2-20261219-100000-0002", "j2-20261220-100000-0003"
    started = json.dumps({"t": "run.started", "seed": "rehydrated"})
    had = [call(1), call(2, "W-1"), call(3, "W-2"), call(4, "audit"), call(5, "W-3")]
    svc.add_run("web", first, files={"calls.jsonl": "\n".join(had[:2]) + "\n", "events.jsonl": asked(first, 2, "W-1", at="2026-12-18T10:20:00Z") + "\n"})
    svc.add_run("web", second, files={"calls.jsonl": "\n".join(had[:4]) + "\n", "task.json": {"seed_from": first},
                                      "events.jsonl": "\n".join([started, asked(second, 3, "W-2", at="2026-12-19T10:20:00Z"), asked(second, 4, "audit", at="2026-12-19T10:40:00Z")]) + "\n"})
    own = [json.loads(had[4])]
    svc.add_run("web", third, status=status, files={"calls.jsonl": "\n".join(had) + "\n", "task.json": {"seed_from": second}, "snapshot.json": {"status": "running", "chat": [], "call_log": own},
                                                    "events.jsonl": "\n".join([started, asked(third, 5, "W-3", at="2026-12-20T10:20:00Z")]) + "\n"})
    log = client.get("/api/state?dept=web" + ("" if status == "running" else f"&run={third}")).json()["call_log"]
    assert [(c["id"], c["fn"], c.get("at")) for c in log] == [(2, "W-1", "2026-12-18T10:20:00Z"), (3, "W-2", "2026-12-19T10:20:00Z"), (4, "audit", "2026-12-19T10:40:00Z"), (5, "W-3", None)], \
        "the first call has no record of its moment, so nobody can say when it was"
    assert not {"prompt", "system", "raw", "reply"} & set(log[0]) and log[0]["usd"] == 0.02 and log[0]["seconds"] == 1.5


def test_the_calls_of_a_deleted_team_are_read_and_say_that_it_is_deleted(api):
    svc, client = api
    svc.add_department("old", "Old site", archived=True)
    ref = svc.add_run("old", files={"calls.jsonl": call(1) + "\n"})
    body = client.get(f"/api/calls?dept=old&run={ref.run_id}").json()
    assert body["project"] == {"name": "Old site", "deleted": True} and body["total"] == 1
    assert client.get("/api/calls?dept=web").json()["project"] == {"name": "Web", "deleted": False}


KNOWN = 'a"known\\secret-0001'
LONG = "long-known-secret-" + "z" * 106
TYPED = "sk-ant-api03-" + "a" * 48
TOKEN = "ghp_" + "b" * 36


@pytest.mark.parametrize("secret", [KNOWN, LONG, TYPED, TOKEN])
def test_a_secret_is_in_no_view_of_a_call(api, secret):
    svc, client = api
    svc.redact = Redactor(environ={"MY_API_KEY": KNOWN, "OTHER_TOKEN": LONG})
    said = "x" * 100 + " " + secret + " and more " + "y" * 200                          # the preview of 160 characters ends inside the long one
    padded = " " * 3950 + "key " + secret + " end"
    live = {"schema": "agent-live/1", "agents": {"W-1": {"text": said + "t" * (rawchat.LIVE_TEXT_CHARS - 220), "tool": secret}}}
    ref = svc.add_run("web", files={"calls.jsonl": call(1, raw=said, prompt=padded, system=said, reason=said, reply={"say": said}) + "\n", "agent_live.json": live})
    for path in ("/api/calls?", "/api/call?id=1&", "/api/agent-live?"):
        got = client.get(f"{path}dept=web&run={ref.run_id}")
        text = json.dumps(got.json(), ensure_ascii=False).replace('\\"', '"').replace("\\\\", "\\")
        assert got.status_code == 200 and "[redacted]" in text
        assert not [i for i in range(len(secret) - 11) if secret[i:i + 12] in text], (path, "a part of it is left")


def test_answers_are_redacted(api):
    svc, client = api
    svc.secrets = ["sk-secret-value"]
    ref = svc.add_run("web", files={"calls.jsonl": call(1, prompt="key sk-secret-value here") + "\n",
                                    "agent_live.json": {"schema": "agent-live/1", "agents": {"W-1": {"text": "sk-secret-value", "tool": ""}}}})
    assert "sk-secret-value" not in client.get(f"/api/calls?dept=web&run={ref.run_id}").text
    assert "sk-secret-value" not in client.get(f"/api/agent-live?dept=web&run={ref.run_id}").text


def test_the_live_tail_reads_agent_live_and_ignores_a_foreign_file(api):
    svc, client = api
    live = {"schema": "agent-live/1", "at": 5, "agents": {"W-1": {"call": 4, "since": 1.0, "step": 6, "text": "so far", "tool": "Read", "tools": 2},
                                                         "bad": "x"}}
    ref = svc.add_run("web", files={"agent_live.json": live})
    body = client.get(f"/api/agent-live?dept=web&run={ref.run_id}").json()
    assert body["agents"] == {"W-1": {"call": 4, "since": 1.0, "step": 6, "text": "so far", "tool": "Read", "tools": 2}} and body["at"] == 5
    other = svc.add_run("web", files={"agent_live.json": {"schema": "else", "agents": {"W-1": {}}}})
    assert client.get(f"/api/agent-live?dept=web&run={other.run_id}").json()["agents"] == {}


def test_the_reader_is_tolerant(tmp_path):
    assert rawchat.call_list(None)["calls"] == [] and rawchat.call_list(str(tmp_path / "missing"))["total"] == 0
    (tmp_path / "calls.jsonl").write_text("[1,2]\n\nnot json\n" + json.dumps({"id": 1, "tokens": "odd", "usd": True}) + "\n", encoding="utf-8")
    rows = rawchat.call_list(str(tmp_path))["calls"]
    assert len(rows) == 1 and rows[0]["tokens"] is None and rows[0]["usd"] is None and rows[0]["prompt_preview"] == ""
