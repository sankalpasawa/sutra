"""D791: scripts/refusals_by_rule.py adds each run's validator_rejections_by_rule over a data folder (SUT-80 part 5)."""
import importlib.util
import json
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "refusals_by_rule.py"
spec = importlib.util.spec_from_file_location("refusals_by_rule", SCRIPT)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def _run(data, team, run_id, summary):
    d = data / "departments" / team / "runs" / run_id
    d.mkdir(parents=True)
    (d / "summary.json").write_text(summary if isinstance(summary, str) else json.dumps(summary))


def test_refusals_are_added_up_by_rule_over_every_run(tmp_path, capsys):
    _run(tmp_path, "pulse", "j2-1", {"validator_rejections_by_rule": {"judge": 3, "atoms_checked": 1}})
    _run(tmp_path, "pulse", "j2-2", {"validator_rejections_by_rule": {"judge": 1, "sends": 2}})
    _run(tmp_path, "web", "j2-3", {"validator_rejections_by_rule": {}})
    _run(tmp_path, "web", "j2-4", {"status": "done"})                                              # made before D633
    _run(tmp_path, "web", "j2-5", "{not json")                                                     # unreadable: skipped
    _run(tmp_path, "web", "j2-6", {"validator_rejections_by_rule": {"x": "3", "y": True, "z": -1}})  # garbage counts nothing
    by_rule, runs, refused = mod.totals(tmp_path)
    assert by_rule == {"judge": 4, "sends": 2, "atoms_checked": 1} and runs == 5 and refused == 2
    assert mod.totals(tmp_path, "web")[0] == {}
    assert mod.main([str(tmp_path), "--team", "pulse"]) == 0
    out = capsys.readouterr().out.splitlines()
    assert out[0] == "2 runs read, 2 with refusals, 7 refusals" and out[1].split() == ["4", "judge"]
