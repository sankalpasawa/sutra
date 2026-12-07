"""D574: a task, a chat turn or a project's step cannot carry the sandbox switch. `POST /api/tasks` and the team's delivery take `settings` of the eleven task keys of
`TaskSettings` (a closed class); `J2_SANDBOX` is not one, and neither is any name of the owner's switch. The engine process then gets `J2_SANDBOX` only from the launcher,
when the owner's switch is in force (tests/engine/test_sandbox_bypass.py). Mutation: add `J2_SANDBOX` to `TaskSettings` and to `TASK_SETTING_KEYS` together (they must agree
at import), and every test below that sends it goes red.
"""
import json

import pytest
from orchestrator.test_api_tasks import TOKEN, error_of, make_client
from orchestrator.test_tasks import tenv  # noqa: F401  (tenv is a fixture)

from sutra_app.orchestrator.errors import AppError
from sutra_app.orchestrator.models import RunSpec, TaskSettings
from sutra_app.orchestrator.runs import ProcessLauncher

NAMES = ("J2_SANDBOX", "J2_SANDBOX_CMD", "J2_RUN_WITHOUT_SANDBOX", "SUTRA_RUN_UNFENCED", "J2_AGENT_TOOLS")


def tasks(t) -> int:
    return t.one("SELECT count(*) FROM tasks")


@pytest.mark.parametrize("name", NAMES)
@pytest.mark.parametrize("value", ["0", "1"])
def test_post_tasks_refuses_a_setting_that_names_the_sandbox_and_creates_no_task(tenv, name, value):
    client = make_client(tenv)
    before = tasks(tenv)
    error_of(client.post("/api/tasks", json={"dept_id": "web", "text": "build it", "settings": {name: value}}, headers={TOKEN: tenv.settings.token}), 422, "validation")
    assert tasks(tenv) == before


@pytest.mark.parametrize("name", NAMES)
def test_a_delivery_to_a_team_refuses_it_the_same_way(tenv, name):
    before = tasks(tenv)
    with pytest.raises(AppError) as refused:
        tenv.service.deliver_to_department("web", "build it", settings={name: "0"})
    assert refused.value.code == "validation" and tasks(tenv) == before


def test_what_a_run_is_started_with_never_holds_the_sandbox_unless_the_launcher_put_it_there(tenv):
    """A run that was accepted (the eleven keys at their widest) is started with an environment that has neither name; only `unfenced=True` adds them."""
    widest = {"J2_OUTPUT": "auto", "J2_BUDGET": "90", "J2_BUDGET_CAP": "200", "J2_FIXES": "1", "J2_MEMORY": "0", "J2_SLIM": "0", "J2_RATES": "0",
              "J2_DECIDE_FOR_ME": "1", "J2_RUN_TEMPLATE": "boutique", "J2_RUN_TEMPLATE_WORKFLOWS": "all", "J2_USD_BUDGET": "12.50"}
    spec = RunSpec.model_validate({"run_id": "j2-20261207-100000-aaaa", "task_id": "tsk_000000000001", "dept_id": "web", "dept_label": "Web", "user_text": "x", "settings": widest})
    assert set(json.loads(spec.model_dump_json())["settings"]) == set(TaskSettings.model_fields)
    launcher = ProcessLauncher(environ={"PATH": "/bin", "J2_SANDBOX": "0", "SUTRA_RUN_UNFENCED": "1"})
    env = launcher.environment(spec)
    assert "J2_SANDBOX" not in env and "SUTRA_RUN_UNFENCED" not in env and env["J2_BUDGET"] == "90"
    assert launcher.environment(spec, unfenced=True)["J2_SANDBOX"] == "0"
