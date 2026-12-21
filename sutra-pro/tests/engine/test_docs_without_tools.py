"""P146 (D617, SUT-68): with builder tools off (the Claude CLI missing or signed out, a Codex-only router, J2_AGENT_TOOLS=0) a writing-only brief is
still built. Each attempt of a documents workflow is ONE plain model call, with no tools grant, whose reply is the tools path's JSON and then each
file between a line `<<<FILE <path>` and a line `FILE>>>`; code checks every path and writes the files all or none into the output folder. With
tools on nothing changes (the tools path's own tests). Made-up data; no network, no model."""
import json
import os
from pathlib import Path

import pytest

from sutra_app.connectors.router import RUN_TOOLS_REFUSED
from sutra_app.engine.port import CompletionResult, ModelError, PortInfo, PreflightResult
from test_engine_patches import fresh_j2, mock_mode  # noqa: F401

DOC = "guide.md holds the opening hours of the Brew Lab"
OK = json.dumps({"say": "@Coordination wrote guide.md", "human_output": "I wrote the guide.", "atom_human_output": "The guide.",
                 "blocked": False, "blocked_reason": None, "next": "Coordination"})


def reply(*files):
    """A plain builder reply: the JSON, then each (path, text) as a file block."""
    return OK + "".join(f"\n<<<FILE {p}\n{t}\nFILE>>>" for p, t in files)


GOOD = reply(("guide.md", "# Guide\n\nOpen 8 to 18."))


@pytest.fixture(scope="module")
def j2(tmp_path_factory):
    with fresh_j2(tmp_path_factory.mktemp("j2-docs")) as mod:
        yield mod


def docs_run(j2, tmp_path):
    """A documents run with W-1 registered: it writes guide.md, which its one check looks for."""
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261210-100000-5a57")
    run._apply_output("documents")
    run.goal, run.budget = {"statement": "a guide for the Brew Lab", "done_when": [DOC]}, 100
    run.run_documents = [{"file": "guide.md", "why": "the brief asks for it"}]
    w = {"id": "W-1", "name": "Write the guide", "purpose": "the guide", "outputs": ["documents/guide.md"], "status": "registered",
         "calls_used": 0, "retries_used": 0, "cost": 5, "charged": True, "cycle": 1, "section": "W-1", "covers": [1], "covers_text": [DOC],
         "dependencies": [], "kind": "build", "envelope": {"model_call_limit": 3, "retry_limit": 2},
         "atoms": [{"id": "W-1.a1", "goal": "the guide", "expected_output": [],
                    "verification": [{"text": "guide.md exists", "type": "file-exists", "target": "guide.md", "expect": True}]}]}
    run.workflows = [w]
    j2.add_workflow_agent("W-1")
    return run, w, Path(run._out_dir())


def scripted(run, *replies):
    """run.call answers with these raw replies in turn; each call's prompt and keywords are kept."""
    seen = []

    def call(fn, fmt, prompt, mock, **kw):
        seen.append({"fmt": fmt, "prompt": prompt, **kw})
        return replies[len(seen) - 1]
    run.call = call
    return seen


def build(run):
    run._build_workflow({"wid": "W-1"})


def system_lines(run):
    return [str(m.get("text") or "") for m in run.chat if m.get("who") == "system"]


# ---- the plain path is taken only with tools off ----------------------------------------------------------------------------------
def test_p146_a_documents_workflow_is_written_by_code_from_one_plain_reply(j2, tmp_path):
    run, w, out = docs_run(j2, tmp_path)
    seen = scripted(run, GOOD)
    build(run)
    assert w["status"] == "done", system_lines(run)
    assert (out / "guide.md").read_text(encoding="utf-8") == "# Guide\n\nOpen 8 to 18.\n"
    assert len(seen) == 1 and seen[0].get("tools") is None and seen[0]["json_reply"] is False
    assert "<<<FILE" in seen[0]["fmt"] and "You have no tools" in seen[0]["fmt"]


def test_p146_tools_on_keeps_the_tools_path(j2, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run, w, out = docs_run(j2, tmp_path)
    seen = []

    def call(fn, fmt, prompt, mock, **kw):
        seen.append(kw)
        (out / "guide.md").write_text("# Guide\n", encoding="utf-8")
        return json.loads(OK)
    run.call = call
    build(run)
    assert w["status"] == "done" and seen[0]["tools"]["cwd"] == str(out) and "json_reply" not in seen[0]
    assert run._general() and run._has_tools()      # D785: the tools path, not the plain one


def test_p146_the_realization_planner_note_names_the_documents_product_with_tools_off(j2, tmp_path):
    """With tools off the type list leaves out every folder type (the planner is not offered one), so the note read it from the type itself
    (it raised StopIteration, a crashed run, once a writing-only brief got this far)."""
    run, w, out = docs_run(j2, tmp_path)
    assert j2.j2_realization.type_list() == []      # D780: no type list; the run's own deliverable is in the note
    assert "The run builds the Documents (documents/*, a folder)" in run._real_note()


# ---- end to end: each way tools are off, through the real call and a live (not mock) port ----------------------------------------
class Port:
    """A live port that answers each call with J2's scripted reply, as a model would; a call with a builder tools grant is refused the way the
    router refuses one no provider can run (RUN_TOOLS_REFUSED). `tools_provider` is what the router's cached status says."""

    def __init__(self, tools_provider):
        self.grants, self._tp = [], tools_provider

    def describe(self):
        return PortInfo(provider="codex", model="gpt-5", mock=False)

    def preflight(self):
        return PreflightResult(ok=True, message="ok", providers=[])

    def tools_provider(self):
        return self._tp

    def complete(self, req, on_progress=None):
        self.grants.append(req.run_tools)
        if req.run_tools is not None:
            raise ModelError(RUN_TOOLS_REFUSED)
        return CompletionResult(text=req.scripted(), provider="codex", model="gpt-5")

    def close(self):
        pass


@pytest.mark.parametrize("tools_provider, agent_tools", [("codex", None), (None, None), ("claude", "0")],
                         ids=["codex-only-router", "claude-signed-out", "J2_AGENT_TOOLS=0"])
def test_p146_a_writing_only_brief_is_planned_and_built_with_tools_off(j2, tmp_path, monkeypatch, llm_reset, tools_provider, agent_tools):
    if agent_tools is not None:
        monkeypatch.setenv("J2_AGENT_TOOLS", agent_tools)
    port = Port(tools_provider)
    llm_reset.configure(port, mock=False)
    assert not llm_reset.tools_on()
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261210-100001-5a57")
    run.post("user", "Write a short guide to the Brew Lab for new staff.")
    run.request, run.mock_deliverables = "Write a short guide to the Brew Lab for new staff.", []
    run._charter_wants({"documents": [{"file": "guide.md", "why": "the brief asks for it"}]})      # P148 (D625): Identity's
    run.goal = {"statement": run.request, "done_when": ["one", "two", "three"]}
    monkeypatch.setattr(run, "_type_choice", lambda picked=False: {"deliverables": [], "plan": {"deliverables": []}, "plan_faults": []})
    assert run._choose_output() is True      # D780: Adaptation named nothing: the run builds under a neutral name, on the one path
    assert run.output == "product" and not any("needs builder tools" in t for t in system_lines(run))
    built, w, out = docs_run(j2, tmp_path / "b")
    build(built)
    assert w["status"] == "done", system_lines(built)
    assert (out / "guide.md").is_file() and (out / "guide.md").read_text(encoding="utf-8").startswith("# guide")
    assert port.grants and all(g is None for g in port.grants)      # no call carried a tools grant, so none met RUN_TOOLS_REFUSED
    assert not [e for e in built.events if RUN_TOOLS_REFUSED in json.dumps(e)]


# ---- the path rules: a reply that breaks one writes nothing, and the builder is told why --------------------------------------------
BAD_PATHS = ["../x.md", "/etc/x", "a/../../x.md", "~/x.md", "C:\\x.md", "C:/x.md", "\\\\server\\share\\x.md", "//server/share/x.md",
             "a\\..\\..\\x.md", ""]


@pytest.mark.parametrize("bad", BAD_PATHS)
def test_p146_an_unsafe_path_writes_nothing_and_is_fed_back(j2, tmp_path, bad):
    run, w, out = docs_run(j2, tmp_path)
    before = {p for p in tmp_path.rglob("*") if p.is_file()}
    seen = scripted(run, reply(("ok.md", "# Fine\n"), (bad, "# Bad\n")), GOOD)
    build(run)
    assert w["status"] == "done" and len(seen) == 2
    assert "is not a relative path inside the output folder" in seen[1]["prompt"]
    assert not (out / "ok.md").exists(), "a reply that breaks one rule writes no file at all"
    new = {p for p in tmp_path.rglob("*") if p.is_file()} - before
    assert not [p for p in new if out not in p.parents and p.name in ("x.md", "ok.md")]


def test_p146_an_absolute_path_inside_the_folder_is_refused_too(j2, tmp_path):
    run, w, out = docs_run(j2, tmp_path)
    seen = scripted(run, reply((str(out / "guide.md"), "# Abs\n")), GOOD)
    build(run)
    assert "is not a relative path inside the output folder" in seen[1]["prompt"]
    assert (out / "guide.md").read_text(encoding="utf-8").startswith("# Guide")


def test_p146_a_link_in_the_folder_is_never_written_through_nor_read(j2, tmp_path):
    run, w, out = docs_run(j2, tmp_path)
    out.mkdir(parents=True, exist_ok=True)
    secret = tmp_path / "outside.md"
    secret.write_text("SECRET-1234\n", encoding="utf-8")
    os.symlink(secret, out / "link.md")
    seen = scripted(run, reply(("link.md", "# Over\n")), GOOD)
    build(run)
    assert secret.read_text(encoding="utf-8") == "SECRET-1234\n"
    assert "goes through a link" in seen[1]["prompt"]
    assert not [s for s in seen if "SECRET-1234" in s["prompt"]], "a link's target is never put into a prompt"


def test_p146_a_linked_folder_is_never_written_through(j2, tmp_path):
    run, w, out = docs_run(j2, tmp_path)
    out.mkdir(parents=True, exist_ok=True)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    os.symlink(elsewhere, out / "sub", target_is_directory=True)
    seen = scripted(run, reply(("sub/x.md", "# Over\n")), GOOD)
    build(run)
    assert not list(elsewhere.iterdir()) and "goes through a link" in seen[1]["prompt"]


def test_p146_a_link_in_the_middle_of_a_path_is_never_written_through(j2, tmp_path):
    """docs/link/file.md: a real folder, then a link, then the file; not only a link as the first or the last name."""
    run, w, out = docs_run(j2, tmp_path)
    (out / "docs").mkdir(parents=True)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    os.symlink(elsewhere, out / "docs" / "link", target_is_directory=True)
    seen = scripted(run, reply(("docs/link/file.md", "# Over\n")), GOOD)
    build(run)
    assert not list(elsewhere.iterdir()) and "goes through a link (docs/link)" in seen[1]["prompt"]


@pytest.mark.parametrize("name, value, words", [("J2_AGENT_MAX_FILES", "1", "over J2_AGENT_MAX_FILES (1)"),
                                                ("J2_AGENT_MAX_BYTES", "40", "over J2_AGENT_MAX_BYTES (40)")])
def test_p146_a_reply_over_a_limit_writes_nothing(j2, tmp_path, monkeypatch, name, value, words):
    monkeypatch.setenv(name, value)
    run, w, out = docs_run(j2, tmp_path)
    seen = scripted(run, reply(("a.md", "# A\n" + "x" * 30), ("b.md", "# B\n" + "y" * 30)), GOOD)
    build(run)
    assert words in seen[1]["prompt"] and not (out / "a.md").exists() and not (out / "b.md").exists()
    assert w["status"] == "done"


# ---- an unreadable reply: one retry with the error, then a stop in plain words ------------------------------------------------------
@pytest.mark.parametrize("bad, words", [("Here is your guide.", "did not start with the JSON object"),
                                        (OK + "\n<<<FILE guide.md\n# Guide\n", "every file goes between"),
                                        (OK, "no file between"),
                                        ('["not", "an object"]\n<<<FILE guide.md\n# G\nFILE>>>', "did not start with the JSON object")])
def test_p146_an_unreadable_reply_is_retried_once_with_the_error(j2, tmp_path, bad, words):
    run, w, out = docs_run(j2, tmp_path)
    seen = scripted(run, bad, GOOD)
    build(run)
    assert w["status"] == "done" and len(seen) == 2 and words in seen[1]["prompt"]
    assert (out / "guide.md").read_text(encoding="utf-8") == "# Guide\n\nOpen 8 to 18.\n"


def test_p146_two_unreadable_replies_stop_the_workflow_in_plain_words(j2, tmp_path):
    run, w, out = docs_run(j2, tmp_path)
    seen = scripted(run, "Here is your guide.", reply(("../guide.md", "# G\n")), GOOD)
    build(run)
    assert len(seen) == 2 and w["status"] == "failed"
    assert [t for t in system_lines(run) if t.startswith("W-1 failed: its reply could not be written as files, twice")], system_lines(run)
    assert not out.exists() or not [p for p in out.rglob("*") if p.is_file()]
    assert not (out.parent / "guide.md").exists()


# ---- all or none --------------------------------------------------------------------------------------------------------------------
def test_p146_a_failed_write_leaves_no_file_of_that_reply(j2, tmp_path, monkeypatch):
    """The second of two files fails to land: the first is put back as it was (a.md had old text) and b.md never appears; no temp file is left."""
    from sutra_app import oslayer
    out = tmp_path / "out"
    out.mkdir()
    (out / "a.md").write_text("old\n", encoding="utf-8")
    real, n = oslayer.replace, []

    def replace(src, dst, **kw):
        n.append(dst)
        if len(n) == 2:
            raise OSError("disk full")
        return real(src, dst, **kw)
    monkeypatch.setattr(oslayer, "replace", replace)
    files = {str(out / "a.md"): "new\n", str(out / "sub" / "b.md"): "b\n"}
    with pytest.raises(OSError, match="disk full"):
        j2.write_files(files)
    assert (out / "a.md").read_text(encoding="utf-8") == "old\n" and not (out / "sub" / "b.md").exists()
    assert sorted(p.name for p in out.rglob("*") if p.is_file()) == ["a.md"]


def test_p146_a_failed_write_is_fed_back_and_writes_nothing(j2, tmp_path, monkeypatch):
    from sutra_app import oslayer
    run, w, out = docs_run(j2, tmp_path)
    real, n = oslayer.replace, []

    def replace(src, dst, **kw):
        n.append(dst)
        if len(n) == 2:
            raise OSError("disk full")
        return real(src, dst, **kw)
    monkeypatch.setattr(oslayer, "replace", replace)
    two = reply(("guide.md", "# Guide\n\nOpen 8 to 18."), ("extra.md", "# Extra"))
    seen = scripted(run, two, GOOD)
    build(run)
    assert "disk full" in seen[1]["prompt"] and w["status"] == "done" and not (out / "extra.md").exists()


def test_p146_a_retry_sees_the_folder_as_it_is(j2, tmp_path):
    """A retry (or a later workflow) gets the folder's files in its prompt, since it cannot read them itself."""
    run, w, out = docs_run(j2, tmp_path)
    out.mkdir(parents=True, exist_ok=True)
    (out / "notes.md").write_text("# Notes\n\nKEEP-THIS-LINE\n", encoding="utf-8")
    seen = scripted(run, GOOD)
    build(run)
    assert "<<<FILE notes.md\n# Notes\n\nKEEP-THIS-LINE\nFILE>>>" in seen[0]["prompt"]
