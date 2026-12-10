"""B10 of the Pulse runs: a brief for an app that sends a Slack message when it runs is not a request to send a file of
this run. With a plan that lists no send, no "A send needs a ... nothing will be sent" warning is posted and no send stage
is added. Before D470 (P54) the brief's words decided the sends, so this fails there. Made-up data only; no network, no model."""
from test_engine_patches import FT, j2ft, mock_mode  # noqa: F401

BRIEF = ("Build Digest, an agent that reads the support inbox. Each time it runs it must send a Slack digest of the open "
         "threads to the team channel.")      # "send ... Slack": the words the old pattern read as a send of this run


def test_an_app_that_sends_when_it_runs_gets_no_send_warning_and_no_send_stage(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-100001-7f3a")
    run.post("user", BRIEF)
    run.request, run.mock_deliverables = BRIEF, [FT]
    run._charter_wants({"documents": [], "sends": []})      # P146 (D625): Identity's charter lists no send of this run
    run.goal = {"statement": BRIEF, "done_when": ["one", "two", "three"]}
    assert run._choose_output() is True
    said = [str(m.get("text") or "") for m in run.chat]
    assert not any("nothing will be sent" in t for t in said), said
    assert not [k for k in run.stages if k in j2ft.j2_send.DEEDS], run.stages
    assert run.output == FT
