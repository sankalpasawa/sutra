"""The real-run result routes (`engine/api/run_output.py`; patch P49, D464). Every run, file and secret here is made up."""
import json
import os
import subprocess

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine import runout
from sutra_app.engine.api import mount, run_output

SECRET = "made-up-secret-value-456"


@pytest.fixture
def api(fake_services, tmp_path, monkeypatch):
    """(services, client, launched, make): make(write, expect, exit_code) records one made-up real run in a new run folder
    of team web and returns (run ref, work folder, row). Nothing is ever really opened: `launched` collects the commands."""
    svc = fake_services
    svc.add_department("web")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    launched = []
    monkeypatch.setattr(run_output, "launch", launched.append)
    monkeypatch.setattr(runout.sys, "platform", "darwin")
    n = iter(range(100))

    def make(write, expect=None, exit_code=0, stdout=""):
        ref = svc.add_run("web")
        run_dir = svc.data_dir / ref.dir
        folder = tmp_path / f"work{next(n)}"
        folder.mkdir()
        before = runout.snapshot(str(folder))
        write(folder)
        rr = {"command": ["python3", "tool.py"], "folder": str(folder), "expect": expect or {"created": [], "changed": [], "deleted": []}}
        keys = runout.record(str(run_dir), "W-1", rr, {"ran": True, "exit": exit_code}, {"stdout": stdout, "stderr": ""}, before,
                             runout.snapshot(str(folder)), "2026-01-01T10:00:00", "2026-01-01T10:00:01", redact=lambda t: t)
        row = {"type": "real_run", "workflow": "W-1", **rr, "ran": True, "exit": exit_code, **keys}
        (run_dir / "receipts.jsonl").write_text(json.dumps(row) + "\n", encoding="utf-8")
        return ref, folder, row
    return svc, TestClient(app, raise_server_exceptions=False), launched, make


def _one(name, text):
    return (lambda f: (f / name).write_text(text, encoding="utf-8")), {"created": [name], "changed": [], "deleted": []}


def test_the_record_is_served_by_its_receipt_id_and_redacted(api):
    svc, client, _, make = api
    ref, _, row = make(*_one("notes.md", "# Notes\n"), stdout=f"used {SECRET}\n")
    svc.secrets = [SECRET]
    got = client.get(f"/api/run-output?dept=web&run={ref.run_id}&id={row['id']}")
    assert got.status_code == 200 and got.headers["cache-control"] == "no-store"
    body = got.json()
    assert body["schema"] == "run-output/1" and body["main_result"]["path"] == "notes.md" and body["stdout"]["tail"] == "used [redacted]"
    assert SECRET not in got.text
    assert client.get(f"/api/run-output?dept=web&id={row['id']}").status_code == 404, "a team with no current run: nothing"


@pytest.mark.parametrize("rid", ["", "rr-W-9-1", "../task", "rr-W-1-1/../x", "task.json"])
def test_an_unknown_or_odd_id_is_404_on_both_reads(api, rid):
    svc, client, _, make = api
    ref, _, _ = make(*_one("notes.md", "# Notes\n"))
    for path in ("/api/run-output", "/api/run-output/result"):
        got = client.get(path, params={"dept": "web", "run": ref.run_id, "id": rid})
        assert (got.status_code, got.json()) == (404, {"error": "not_found"}), (path, rid)


def test_a_text_result_comes_in_parts_never_more_than_the_limit(api):
    svc, client, _, make = api
    body = "".join(f"{i},made-up,{i * 2}\n" for i in range(60000))      # a large CSV: about 1 MB
    ref, _, row = make(*_one("table.csv", body))
    cap = runout.limits()["chunk_bytes"]
    assert len(body) > 3 * cap
    parts, offset = [], 0
    while True:
        got = client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}&offset={offset}&limit=99999999").json()
        assert len(got["text"].encode()) <= cap and got["name"] == "table.csv" and got["size"] == len(body)
        parts.append(got["text"])
        if got["eof"]:
            break
        offset = got["next"]
    assert "".join(parts) == body and len(parts) >= 4
    small = client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}&offset=0&limit=10").json()
    assert small["text"] == body[:10] and small["next"] == 10 and small["eof"] is False


def test_the_served_text_is_redacted_again(api):
    svc, client, _, make = api
    ref, _, row = make(*_one("r.txt", f"value {SECRET}\n"))      # the fixture's record() redacts nothing: the route still does
    svc.secrets = [SECRET]
    got = client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}")
    assert got.json()["text"] == "value [redacted]\n" and SECRET not in got.text
    down = client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}&download=1")
    assert down.content == b"value [redacted]\n" and SECRET.encode() not in down.content


def test_a_picture_is_served_inline_and_any_other_file_that_is_not_text_as_a_download(api):
    svc, client, _, make = api
    png = b"\x89PNG\r\n\x1a\n\x00made-up\x00"
    ref, _, row = make(lambda f: (f / "chart.png").write_bytes(png), {"created": ["chart.png"], "changed": [], "deleted": []})
    got = client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}")
    assert got.content == png and got.headers["content-type"] == "image/png" and "content-disposition" not in got.headers
    assert got.headers["x-content-type-options"] == "nosniff" and got.headers["content-security-policy"].startswith("sandbox")
    ref, _, row = make(lambda f: (f / "data.bin").write_bytes(b"\x00\x01\x02"), {"created": ["data.bin"], "changed": [], "deleted": []})
    got = client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}")
    assert got.content == b"\x00\x01\x02" and got.headers["content-type"] == "application/octet-stream"
    assert got.headers["content-disposition"] == 'attachment; filename="data.bin"'


def test_a_text_result_downloads_whole_as_an_attachment(api):
    svc, client, _, make = api
    ref, _, row = make(*_one("page.html", "<script>made-up</script>\n"))
    got = client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}&download=1")
    assert got.content == b"<script>made-up</script>\n" and got.headers["content-type"] == "application/octet-stream"
    assert got.headers["content-disposition"] == 'attachment; filename="page.html"', "never served as a page of the app"


def test_a_failed_run_has_a_record_and_no_result_to_serve(api):
    svc, client, _, make = api
    ref, _, row = make(*_one("half.txt", "x"), exit_code=1)
    assert client.get(f"/api/run-output?dept=web&run={ref.run_id}&id={row['id']}").json()["status"] == "failed"
    assert client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}").status_code == 404


def test_the_reads_need_a_team_and_only_that_teams_run(api):
    svc, client, _, make = api
    ref, _, row = make(*_one("notes.md", "# Notes\n"))
    svc.add_department("sales")
    assert client.get(f"/api/run-output?id={row['id']}").status_code == 400
    assert client.get(f"/api/run-output?dept=sales&run={ref.run_id}&id={row['id']}").status_code == 404


def test_open_and_show_in_folder_need_the_token(api):
    svc, client, launched, make = api
    _, _, row = make(*_one("notes.md", "# Notes\n"))
    for path in ("/api/run-output/open", "/api/run-output/folder"):
        assert client.post(path + "?dept=web", json={"id": row["id"]}).status_code == 401
    assert launched == []


def test_open_and_show_in_folder_use_the_rows_own_folder_and_file(api):
    svc, client, launched, make = api
    ref, folder, row = make(*_one("notes.md", "# Notes\n"))
    head = {"X-Sutra-Token": svc.token}
    path = os.path.join(os.path.realpath(folder), "notes.md")
    got = client.post("/api/run-output/open?dept=web", json={"id": row["id"], "run": ref.run_id, "path": "/etc/hosts", "folder": "/"}, headers=head)
    assert (got.status_code, got.json()) == (200, {"ok": True}) and launched == [["open", path]], "a path in the request is ignored"
    got = client.post("/api/run-output/folder?dept=web", json={"id": row["id"], "run": ref.run_id}, headers=head)
    assert got.json() == {"ok": True} and launched[-1] == ["open", "-R", path]
    got = client.post("/api/run-output/open?dept=web", json={"id": row["id"]}, headers=head)
    assert got.status_code == 409 and got.json()["error"] == "This real run is not on record.", "no run named and none current"


def test_open_refuses_with_plain_words_and_show_in_folder_still_works(api):
    svc, client, launched, make = api
    head = {"X-Sutra-Token": svc.token}
    ref, folder, row = make(*_one("go.command", "echo made-up\n"))
    got = client.post("/api/run-output/open?dept=web", json={"id": row["id"], "run": ref.run_id}, headers=head)
    assert got.status_code == 409 and got.json() == {"ok": False, "error": "This kind of file is not opened from here. Use Show in folder."}
    assert launched == []
    assert client.post("/api/run-output/folder?dept=web", json={"id": row["id"], "run": ref.run_id}, headers=head).json() == {"ok": True}
    assert launched == [["open", "-R", os.path.join(os.path.realpath(folder), "go.command")]]
    got = client.post("/api/run-output/open?dept=web", json={"id": "rr-W-9-9", "run": ref.run_id}, headers=head)
    assert got.status_code == 409 and got.json()["error"] == "This real run is not on record."
    assert client.post("/api/run-output/open?dept=web", content=b"[1]", headers=head).status_code == 400


def test_a_command_that_fails_is_a_plain_refusal(api, monkeypatch):
    svc, client, _, make = api
    ref, _, row = make(*_one("notes.md", "# Notes\n"))

    def fail(argv):
        raise subprocess.CalledProcessError(1, argv)
    monkeypatch.setattr(run_output, "launch", fail)
    got = client.post("/api/run-output/open?dept=web", json={"id": row["id"], "run": ref.run_id}, headers={"X-Sutra-Token": svc.token})
    assert got.status_code == 409 and got.json() == {"ok": False, "error": "The computer could not open it."}


def test_the_explorer_gets_the_path_in_quotes_and_its_exit_code_is_no_error(monkeypatch):
    """Nothing is really started: the call that would start it is stood in for."""
    started = []

    class Started:
        returncode = 1

        def __init__(self, line, **how):
            started.append((line, how))
    monkeypatch.setattr(run_output.subprocess, "Popen", Started)
    monkeypatch.setattr(run_output.oslayer, "IS_WINDOWS", True)
    run_output.launch(["C:\\Windows\\explorer.exe", "/select,", "C:\\made up, too\\a.md"])
    run_output.launch(["C:\\Windows\\explorer.exe", "C:\\made,up"])
    assert [line for line, _ in started] == ['C:\\Windows\\explorer.exe /select, "C:\\made up, too\\a.md"', 'C:\\Windows\\explorer.exe "C:\\made,up"']
    assert all(how["creationflags"] & 0x08000000 for _, how in started), "no window of a console"


# ---- the copied result as a page for a frame ----------------------------------------------------------------------------------
def test_a_markdown_result_is_shown_in_the_document_reader(api):
    svc, client, _, make = api
    ref, _, row = make(*_one("notes.md", f"# Made-up notes\n\n## First part\n\nA line with {SECRET}.\n"))
    svc.secrets = [SECRET]
    got = client.get(f"/api/run-output/view?dept=web&run={ref.run_id}&id={row['id']}")
    assert got.status_code == 200 and got.headers["content-type"].startswith("text/html")
    assert "Made-up notes" in got.text and "On this page" in got.text and 'href="#first-part"' in got.text, "the reader of D455, with its contents list"
    assert SECRET not in got.text and "[redacted]" in got.text
    assert 'id="dl"' not in got.text, "no Download menu in the reader: the Result tab has its own"
    assert got.headers["content-security-policy"].startswith("sandbox allow-scripts"), "the engine's usual frame policy"


def test_an_html_result_is_shown_as_a_page_that_runs_no_script(api):
    svc, client, _, make = api
    ref, _, row = make(*_one("page.html", "<h1>Made-up page</h1><script>window.x = 1</script>\n"))
    got = client.get(f"/api/run-output/view?dept=web&run={ref.run_id}&id={row['id']}")
    assert got.status_code == 200 and "<h1>Made-up page</h1>" in got.text
    csp = got.headers["content-security-policy"]
    assert csp.startswith("sandbox;") and "allow-scripts" not in csp and "default-src 'none'" in csp and "script-src" not in csp
    assert got.headers["x-content-type-options"] == "nosniff" and got.headers["cache-control"] == "no-store"


def test_an_svg_result_is_shown_as_a_picture(api):
    svc, client, _, make = api
    ref, _, row = make(*_one("drawing.svg", "<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>\n"))
    got = client.get(f"/api/run-output/view?dept=web&run={ref.run_id}&id={row['id']}")
    assert got.status_code == 200 and "<img src='data:image/svg+xml;base64," in got.text and "<script>" not in got.text
    assert "allow-scripts" not in got.headers["content-security-policy"]


def test_the_view_refuses_other_kinds_large_files_and_unknown_ids(api, monkeypatch):
    svc, client, _, make = api
    ref, _, row = make(*_one("title.txt", "Made-up title\n"))
    assert client.get(f"/api/run-output/view?dept=web&run={ref.run_id}&id={row['id']}").status_code == 404, "plain text is read in parts"
    ref, _, row = make(*_one("big.md", "# Big\n" + "x" * 2000))
    monkeypatch.setitem(runout.config()["limits"], "render_cap_bytes", 1000)
    assert client.get(f"/api/run-output/view?dept=web&run={ref.run_id}&id={row['id']}").status_code == 404, "over the cap: text, in parts"
    assert client.get(f"/api/run-output/result?dept=web&run={ref.run_id}&id={row['id']}").json()["text"].startswith("# Big")
    assert client.get(f"/api/run-output/view?dept=web&run={ref.run_id}&id=rr-W-9-9").status_code == 404


def test_the_record_says_the_folder_as_a_person_reads_it_and_counts_the_lines(api, monkeypatch, tmp_path):
    svc, client, _, make = api
    monkeypatch.setenv("HOME", str(tmp_path))
    ref, folder, row = make(*_one("rows.csv", "a,b\n1,2\n3,4\n"))
    rec = client.get(f"/api/run-output?dept=web&run={ref.run_id}&id={row['id']}").json()
    assert rec["folder"] == str(folder) and rec["folder_shown"] == "~/" + folder.name and rec["main_result"]["lines"] == 3


def test_open_takes_the_run_from_the_query_too(api):
    svc, client, launched, make = api
    ref, folder, row = make(*_one("notes.md", "# Notes\n"))
    got = client.post(f"/api/run-output/folder?dept=web&run={ref.run_id}", json={"id": row["id"]}, headers={"X-Sutra-Token": svc.token})
    assert got.json() == {"ok": True} and launched == [["open", "-R", os.path.join(os.path.realpath(folder), "notes.md")]]
