"""D852: a workflow is done only when it published a build of its own. D853: the checks written after the plan name their files from
inside the output folder. Both from run j2-20261222-093706-773f. Offline only."""
import os

import pytest

from test_builder_retry_sut77 import _build
from test_engine_patches import FT, j2ft, sort_run  # noqa: F401
from test_pulse_blockers import wf


@pytest.mark.parametrize("earlier", [False, True])
def test_a_builder_whose_every_call_failed_is_not_done(j2ft, tmp_path, monkeypatch, earlier):
    """W-12: its calls were cancelled, 11 workflows before it had published builds, and it was done with no file and no check."""
    if earlier:
        apply = j2ft.J2Run._apply_output
        monkeypatch.setattr(j2ft.J2Run, "_apply_output", lambda self, *a, **k: (apply(self, *a, **k), self.sites.append("built before"))[0])

    class Dead(dict):
        def get(self, *a):
            raise RuntimeError("the model router was closed")
    run, w, prompts = _build(j2ft, tmp_path, monkeypatch, [Dead()])
    assert bool(run.sites) is earlier and len(prompts) > 1
    assert w["status"] == "failed" and w["failure"][0] == "no_build", w


def _run(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-120000-7a77")
    run._apply_output(FT)
    os.makedirs(run._out_dir(), exist_ok=True)
    return run, os.path.basename(run._out_rel())


def _atom(name):
    return {"id": "a1", "goal": "g", "how": {"steps": f"Write {name}/pulse/guard.py."},
            "expected_output": [{"text": "guard", "kind": "file", "target": f"{name}/pulse/guard.py"}],
            "verification": [{"text": "tests pass", "type": "test-passed", "target": f"{name}/tests/test_guard.py", "expect": True}]}


def test_a_check_written_after_the_plan_names_its_file_from_inside(j2ft, tmp_path):
    run, name = _run(j2ft, tmp_path)
    a = run._atoms_in([_atom(name)])[0]
    assert {c["target"] for c in a["verification"]} == {"tests/test_guard.py", "pulse/guard.py"}
    assert a["expected_output"][0]["target"] == "pulse/guard.py" and a["how"]["steps"] == "Write pulse/guard.py."


def test_a_build_that_holds_a_folder_of_that_name_keeps_its_paths(j2ft, tmp_path):
    run, name = _run(j2ft, tmp_path)
    os.makedirs(os.path.join(run._out_dir(), name))
    assert run._atoms_in([_atom(name)])[0]["verification"][0]["target"] == f"{name}/tests/test_guard.py"


def test_a_wave_member_is_told_the_files_from_inside(j2ft, tmp_path):
    run, name = _run(j2ft, tmp_path)
    a, b = ({**wf(i, i, "running"), "outputs": [f"{name}/{i}.py"]} for i in ("W-1", "W-2"))
    run.wave_member, run.wave_members = "W-1", [{"id": "W-1", "w": a}, {"id": "W-2", "w": b}]
    note = run._wave_note(a)
    assert "W-2 writes W-2.py" in note and "(W-1.py)" in note and f"{name}/" not in note
