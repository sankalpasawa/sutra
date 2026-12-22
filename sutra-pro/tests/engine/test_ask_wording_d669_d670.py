"""D669 (P185, R-36) and D670 (P186, R-24), from run j2-20261214-143319-2585.

D669: the "stuck" question opened with "The plan for Pulse is in place", then listed 8 items not right. Identity's words now
open with why the team stopped. D670: a builder's "Assumption:" that the brief does not settle reaches the Requester through
Audit's needs_requester_fact (the question path that exists), not a new pause."""
import inspect

from sutra_app.engine import j2


def test_a_limit_question_opens_with_why_the_team_stopped():
    src = inspect.getsource(j2.J2Run)
    assert "first, in one plain sentence, why the team stopped" in src
    assert 'never "the plan is in place" or other good news first' in src


def test_audit_asks_about_an_unsettled_builder_assumption():
    """D795 (S4a): the clause lived in the page audit (_audit_site) until the core slice deleted it; it is back on _audit_doc, the
    audit every run uses, so an item that rests on a builder's guess reaches Identity's _fact_question."""
    src = inspect.getsource(j2.J2Run._audit_doc)
    assert "builder\\'s \"Assumption:\" line that the brief and the Requester\\'s answers do not settle: say the guess" in src
    assert "_fact_question(x) for x in facts" in inspect.getsource(j2.J2Run._identity_audit)
