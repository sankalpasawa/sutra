"""D561 (P92): a real run and a dry run may only read the folder the program was built in (B-0018, run
j2-20261204-055653-1e44: two scripts wrote beside themselves and failed once each in the sandbox). Made-up programs: no network,
no model, no sandbox (the refusal is printed as the sandbox's would be)."""
import sys

from test_engine_patches import j2ft  # noqa: F401

REFUSED = """import os, sys
here = os.path.dirname(os.path.abspath(__file__))
print("Traceback (most recent call last):", file=sys.stderr)
print("PermissionError: [Errno 1] Operation not permitted: '%s'" % os.path.join({where}, "data", "profile.json"), file=sys.stderr)
sys.exit(1)
"""


def ran(j2ft, tmp_path, where):
    out, work = tmp_path / "pulse_app", tmp_path / "work"
    out.mkdir(), work.mkdir()
    (out / "profile.py").write_text(REFUSED.format(where=where), encoding="utf-8")
    return j2ft.real_run(str(out), {"command": [sys.executable, "profile.py"], "folder": str(work)}, 30)


def test_d561_a_write_refused_in_the_built_folder_is_named_with_the_rule(j2ft, tmp_path):
    res = ran(j2ft, tmp_path, "here")
    assert res["exit"] == 1, res
    assert "could not write data/profile.json: the folder it was built in is read-only when it runs" in res["evidence"], res
    assert "write under its working directory" in res["evidence"], res


def test_d561_a_write_refused_elsewhere_keeps_the_programs_last_line(j2ft, tmp_path):
    res = ran(j2ft, tmp_path, "os.getcwd()")
    assert "PermissionError" in res["evidence"] and "read-only when it runs" not in res["evidence"], res


def test_d561_the_planner_is_told_the_built_folder_is_read_only(j2ft):
    rule = (j2ft.os.path.dirname(j2ft.__file__) + "/artifacts/real_run.md")
    with open(rule, encoding="utf-8") as f:
        text = f.read()
    assert "the folder it was built in is read-only" in text and "never from its own file's location" in text, text
