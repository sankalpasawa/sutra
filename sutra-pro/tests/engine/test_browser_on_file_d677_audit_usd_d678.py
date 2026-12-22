"""D677 (P193, R-44): run j2-20261214-154559-ad04's W-15 wrote its own browser test, which a sandboxed rerun can't start (headless
Chrome writes ~/Library and the system temp folder); an agent folder may now check an HTML file it keeps with code's own browser
checks, advisory as for a page. D678 (P194, R-45): the same run crashed at Audit: its read-only tool call had a builder's $2 cap."""
import inspect

from sutra_app.engine import j2, j2_types


def test_the_agent_form_offers_code_browser_checks_as_advice():
    assert {"element-count", "behavior-steps", "tap-targets"} <= set(j2_types.form_check_types("agent"))
    form = j2_types.form("agent")
    assert {"element-count", "behavior-steps", "tap-targets"} <= set(form.get("advisory_checks") or [])


def test_a_folder_browser_check_reads_the_named_file(tmp_path):
    (tmp_path / "view.html").write_text('<html><body><ul><li class="row">a</li><li class="row">b</li></ul></body></html>')
    # D794: a check of one file names it in "file" (CHECK_READS); code reads that file, with its browser for a selector
    assert j2.CHECK_READS["element-count"] == "file"
    res = j2.run_check({"type": "element-count", "target": ".row", "expect": 2, "file": "view.html"}, str(tmp_path),
                       (tmp_path / "view.html").read_text(), False)
    assert res["pass"] is True, res


def test_audit_tools_may_spend_what_the_run_has_left():
    src = inspect.getsource(j2)
    assert 'left = self.usd_limit - self.usd_used if (USD_BUDGET or STEP_USD) else 0.0' in src
    assert '"usd": max(float(agent_setting("J2_AGENT_USD")), left)' in src
