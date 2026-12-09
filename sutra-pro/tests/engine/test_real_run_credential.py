"""D601 (P123, SUT-55 part 1): a program that needs a service credential (the Google key, the Slack token) is verified by the owner's real run, never by a builder, who has none. The planner's
real-run rule says so. No model, no network: the rule is a vendored text file and the way it joins the planner's rules is code."""
from pathlib import Path

from test_engine_patches import FT, j2ft  # noqa: F401

SENTENCE = ("A program that needs a service credential (an API key, a token) is verified by this real run, which is given the credential by file path in its settings, "
            "and never by a builder, who has none")


def rule_text(j2ft):
    return (Path(j2ft.__file__).parent / "artifacts" / "real_run.md").read_text(encoding="utf-8")


def test_p123_the_planner_is_told_a_credential_program_is_verified_by_the_real_run(j2ft):
    text = rule_text(j2ft)
    assert text.count(SENTENCE) == 1, text
    assert 'list every done-when item that only the live service can meet in "checks"' in text and "plan no check of the build that needs the credential" in text
    assert "the folder it was built in is read-only" in text      # P92's sentence is still there: the two coexist
    assert text.index("the folder it was built in is read-only") < text.index(SENTENCE)


def test_p123_the_sentence_joins_the_planners_rules_only_with_tools_and_a_test_runner(j2ft, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261209-090100-5e12")
    run._apply_output(FT)
    assert run.out.get("test_runner") and j2ft.llm.tools_on()
    assert SENTENCE in run.ATOM_RULES
    monkeypatch.setenv("J2_AGENT_TOOLS", "0")
    run._apply_output(FT)
    assert SENTENCE not in run.ATOM_RULES
