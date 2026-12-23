# Known order-dependent failure: test_api_ops engine settings source

`tests/ops/test_api_ops.py::test_the_engine_settings_source_is_defaults_then_the_file_then_the_environment` passes alone and fails in a
full pytest run with `assert 'the process environment' == 'defaults'`.

- Cause: earlier tests leave engine setting variables (`J2_*`) in `os.environ`. Two of them go through code that copies the settings into the
  process environment on purpose: `sutra_app/engine/views.py` (`os.environ.update(names)`) and `sutra_app/engine/host/loop.py`
  (`os.environ.update(self.settings.to_env())`); two set variables directly (`test_after_real_run_sut76`, `test_engine_patches` P42).
  The ops route then reports the environment as a settings source.
- Proof it is on main, not a branch's: on `origin/main` c2c33c47a, running
  `tests/engine/test_engine_views.py::test_every_get_route_of_a_live_run_has_the_shape_j2_gave`,
  `tests/engine/test_pre_d472_followup.py::test_the_host_starts_the_follow_up_as_a_new_run_with_the_old_documents_as_upstream_and_says_why`
  and then the ops test fails the ops test the same way (found on the D819 branch, 23 Dec 2026).
- Not fixed here: the fix is a cleanup of `os.environ` around those tests (or the host's copy), which is other work. Until then, compare a
  branch's full run with main's by name: this test failing on both is not a regression.
- Earlier record of the same test as flaky, for another cause (a temp path holding "77"): `docs/ai/untested-not-failing/plan.md`, T4.

## A second case, from main's 31 commits of 22-23 Dec (fc89bf6a1)

`tests/engine/test_sandbox_bypass_host.py::test_a_setting_line_in_the_inbox_carries_decide_for_me_and_nothing_that_could_reach_the_sandbox`
asserts `"J2_SANDBOX" not in os.environ`. `sutra_app/connectors/tools/trial_tools.py` sets `os.environ["J2_SANDBOX"] = "1"` when it is
imported, so any earlier test that imports it (`tests/connectors/test_try_real_run_d797.py`) fails this one in a full run. Shown on
`origin/main` 608f798ac: that connectors file, then the test, fails it the same way. Not fixed here (other work).
