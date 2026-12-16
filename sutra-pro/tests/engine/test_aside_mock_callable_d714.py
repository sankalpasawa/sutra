"""D714 (P215, R-66): the aside's scripted reply is a callable, as every model call's is. It was a plain string; a real model call
(CompletionRequest.scripted) refused it, so Identity never answered a message the owner wrote during a run (Lantern Drift run b3dd:
"Asha could not answer just now"). The D698 tests replaced the call itself and did not see it."""
from sutra_app.engine import j2, llm


def test_the_aside_mock_is_callable_and_gives_a_say():
    assert callable(j2.ASIDE_MOCK)
    assert llm.extract_json(j2.ASIDE_MOCK())["say"]


def test_an_aside_answered_through_the_model_call_is_posted(tmp_path, monkeypatch):
    """The whole path through llm.ask (mock mode), the call itself not replaced."""
    monkeypatch.setattr(llm, "MOCK", True)
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-113924-b3dd")
    run._aside_reply("what are you guys doing?")
    said = [m for m in run.chat if m.get("who") == "identity" and m.get("aside")]
    assert said and "could not answer" not in str(run.chat)
