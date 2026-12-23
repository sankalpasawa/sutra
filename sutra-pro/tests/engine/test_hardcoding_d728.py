"""D728 (P225): leftovers of the website and document prototype, removed (~/Downloads/Sutra-Hardcoding-Audit.md rows 11, 16, 21, 22).
Sutra is the harness; the model writes the words and code does the mechanics."""
from test_engine_patches import inbox_run, j2ft  # noqa: F401


def test_code_no_longer_rewrites_the_models_words(inbox_run, monkeypatch):
    monkeypatch.setattr(type(inbox_run), "doc", True, raising=False)
    assert not hasattr(inbox_run, "_requester_noun")      # D810: the stub that returned the model's words unchanged went
    text = "Your website is ready: the site has a contact page."
    inbox_run.post("identity", text, to_user=True)
    assert inbox_run.chat[-1]["text"].endswith(text)


def test_the_fact_question_is_audits_as_it_wrote_it(inbox_run, monkeypatch):
    monkeypatch.setattr(type(inbox_run), "doc", True, raising=False)
    q = inbox_run._fact_question({"needs_requester_fact": "How many orders a day are expected"})
    assert "over what time" not in q["question"] and "per week or per term" not in q["question"]


def test_a_milestone_is_for_any_type_not_only_a_page(inbox_run, monkeypatch):
    monkeypatch.setenv("J2_MILESTONE_EMAILS", "1")
    reached = []
    monkeypatch.setattr(inbox_run, "_confirm_send", lambda h: reached.append(h) or True)
    assert inbox_run._milestone({}) is True and reached      # an agent-form type reaches the send; before P225 it returned at once
