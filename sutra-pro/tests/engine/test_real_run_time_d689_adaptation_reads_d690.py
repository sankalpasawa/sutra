"""D689 (P201, R-51): run j2-20261215-080322-e3d7's dry run read 30 days of five mailboxes one thread at a time past the one-hour
limit; D641's time rule told the planner it could set a "timeout", and now also asks for a read that fits it.
D690 (P202, R-50): the same run's Adaptation had no tools and planned two fix rounds from the error text alone; after an audit it
now reads the built folder with Audit's read-only tools, at a builder's cap."""
import inspect

from sutra_app.engine import j2


def test_the_planner_is_told_the_real_run_time_limit_and_how_to_set_it():
    rule = j2.REAL_RUN_TIME_RULE
    assert "no time limit by default" in rule and '"timeout"' in rule      # P291 (D810): was "up to an hour" and "in parallel or in batches" in rule
    assert j2.real_run_timeout({"timeout": 7200}) == 7200.0      # the number it tells the planner to set is the one code reads


def test_adaptation_reads_the_built_folder_after_an_audit_at_a_builders_cap():
    src = inspect.getsource(j2.J2Run._turn_adaptation)
    assert 'reads = {**t, "usd": float(agent_setting("J2_AGENT_USD"))} if self.audits and (t := self._audit_tools()) else None' in src
    assert '**({"tools": reads} if reads else {})' in src and "THE BUILT FOLDER" in src
