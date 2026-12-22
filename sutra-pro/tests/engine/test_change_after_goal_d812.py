"""D812 (P293, R-146; the owner's choice, 22 Dec): a change after the goal goes to Identity's J2.a first, with J2_FIXES off as in the
app. pulse-slack-32's dashboard follow-up went straight to Adaptation, the charter never named the dashboard, and its plan was refused
twice. No network, no model."""
from test_engine_host import j2  # noqa: F401  (fixture)
from test_engine_patches import MORNING, make_run, morning_goal, site_run  # noqa: F401  (fixtures and helpers)


def test_a_change_after_the_goal_goes_to_identitys_intake_with_the_change(site_run, monkeypatch):
    monkeypatch.delenv("J2_FIXES", raising=False)
    monkeypatch.delenv("J2_CHANGE", raising=False)
    run = site_run
    morning_goal(run)
    assert run.fixes is False
    run.post("user", "Add a dashboard with a Send button")
    run.feedback = "Add a dashboard with a Send button"
    went = []
    monkeypatch.setattr(run, "_handoff", lambda to, **h: went.append((to, h)))
    run._run()
    assert went and went[0][0] == "identity" and went[0][1]["kind"] == "intake", went
    assert went[0][1]["change"] == "Add a dashboard with a Send button"
    assert not any(to == "adaptation" for to, _ in went), "never straight to Adaptation with the change in words only"
