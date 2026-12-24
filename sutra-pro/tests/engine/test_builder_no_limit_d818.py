"""D818 (P297): the owner, 23 Dec: no time limit on workflows. A builder's AI call had 600 s by default, and the setting's "0 = no limit"
fell to the router's 15-minute default. Now unset or 0 is no limit (a day, as the connectors need a number); a number set stays."""
import pytest

from test_engine_patches import j2ft  # noqa: F401  (fixture used by name)


@pytest.mark.parametrize("value, seconds", [(None, 86400.0), ("", 86400.0), ("0", 86400.0), ("3600", 3600.0), ("90.5", 90.5)])
def test_unset_or_zero_is_no_limit_and_a_set_number_stands(j2ft, monkeypatch, value, seconds):
    if value is None:
        monkeypatch.delenv("J2_BUILDER_TIMEOUT", raising=False)
    else:
        monkeypatch.setenv("J2_BUILDER_TIMEOUT", value)
    assert j2ft.builder_timeout() == seconds


def test_the_app_setting_defaults_to_no_limit():
    from sutra_app.engine.spec import EngineSettings
    assert EngineSettings().builder_timeout == 0
