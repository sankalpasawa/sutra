"""D732 (P229), hard-coding audit rows 12 to 15 and 17: code split outputs into "a page" and "a PRD". A non-page stage was priced on
the PRD card; a document's charter facts were never checked against the brief; a folder's build text was parsed as HTML; the export
named the forms page, agent and notes; and a follow-up run was seeded only with site/, artifacts/ and .md/.docx files, so an agent's
folder or a page's out/ never reached it. Now each follows the type's own data."""
import json
from pathlib import Path

from test_engine_patches import fresh_j2


def test_a_stage_costs_only_a_send_deeds_fixed_price(tmp_path):      # D841: no rate card, so no type has a card of its own
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-120000-7f3a")
        assert "rates" not in j2.output_def("documents")
        assert run._stage_cost("documents") == 0      # the product's workflows are priced by Adaptation's estimates, later
        assert run._stage_cost("send_email") == j2.RATES_DEED()["send_email"] == 5      # rates.json "rates_deed"


def test_a_documents_facts_are_checked_too(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-120001-7f3a")
        run.request, run.doc = "A guide for Campus Notes.", True
        assert run._fact_problems({"facts": ["Open 9 to 5"]}) == ["Open 9 to 5"]      # invented: it is nowhere in the brief


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_the_export_and_the_follow_up_seed_follow_the_forms_data(tmp_path):
    """D841: the folder form is the one path's ("folder"); the page's out/ and site/ of runs saved before D840 are neither exported nor seeded."""
    from sutra_app.engine.host import export, loop
    run = tmp_path / "old-run"
    write(run / "pulse_app" / "main.py", "print('hi')")
    write(run / "pulse_app" / "lib" / "util.py", "x = 1")
    write(run / "out" / "index.html", "<html>game</html>")
    write(run / "site" / "index.html", "<html>v3</html>")
    write(run / "goal.json", "{}")
    rows = [{"file": "pulse_app/main.py", "form": "folder"}, {"file": "site/index.html", "form": "page"}]
    write(run / "artifacts.json", json.dumps({"rows": rows}))
    assert export.deliverable_files(run, rows) == ["pulse_app/lib/util.py", "pulse_app/main.py"]
    assert export.deliverable_files(run, [{"file": "pulse_app/main.py", "form": "agent"}]) == ["pulse_app/main.py"], "a form saved before D840 is a file"
    assert export.deliverable_files(run, [{"file": "notes.md", "form": "document"}]) == []      # a file row never takes out/
    dest = tmp_path / "upstream"
    loop.Host._copy_seed_files(None, run, dest)
    got = sorted(p.relative_to(dest).as_posix() for p in dest.rglob("*") if p.is_file())
    assert {"pulse_app/main.py", "pulse_app/lib/util.py", "goal.json"} <= set(got)      # the folder output, whole
    assert not {"out/index.html", "site/index.html"} & set(got)
