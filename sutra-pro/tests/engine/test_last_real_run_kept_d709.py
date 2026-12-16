"""D709 (P214, R-63): Adaptation is shown the last real run planned, so a real_run it proposes keeps the settings and secret files the program
still reads. Run 0531's fix round (W-17) planned a new real run without W-15's secret_files; the sandbox refused both key files and its dry run
failed, which cost a whole fix round."""
import inspect

from test_engine_patches import fresh_j2  # noqa: F401


def test_the_newest_workflow_with_a_real_run_is_the_last_one(tmp_path):
    with fresh_j2(tmp_path / "e") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-094029-0531")
        run.workflows = [{"id": "W-1"}]
        assert run._last_real_run() is None
        old = {"command": ["python3", "run.py"], "secret_files": {"KEY_FILE": "/keys/a.json"}}
        run.workflows = [{"id": "W-15", "real_run": old}, {"id": "W-16"}, {"id": "W-17", "real_run": "not a plan"}]
        assert run._last_real_run()["id"] == "W-15"
        run.workflows.append({"id": "W-18", "real_run": {"command": ["python3", "run.py", "--send"]}})
        assert run._last_real_run()["id"] == "W-18"


def test_adaptation_task_names_the_last_real_run(tmp_path):
    with fresh_j2(tmp_path / "e") as j2:
        text = inspect.getsource(j2.J2Run)
        assert "THE LAST REAL RUN PLANNED (" in text
        assert "carry over every setting and secret file the program still reads" in text
