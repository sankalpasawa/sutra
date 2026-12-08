"""P56 (D472): the document chain as `_plan_stages` built it before D472, for the tests of the chain machinery that stays for old runs
(`_next_stage`, `_begin_stage`, rehydrating a chain, a send after documents). New runs never build a chain; these tests restore the old planning
step on purpose. The code is `legacy/old_chain.py`, which the legacy scripts use too. Test code only: nothing in sutra_app imports this module."""
import importlib.util
import pathlib

_spec = importlib.util.spec_from_file_location("legacy_old_chain", pathlib.Path(__file__).resolve().parent / "legacy" / "old_chain.py")
_old = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_old)
old_plan_stages = _old.old_plan_stages


def restore(monkeypatch, *modules):
    """Every J2Run of these modules plans as before D472 until the test ends."""
    for m in {id(m): m for m in modules if m is not None and hasattr(m, "J2Run")}.values():
        _old.restore(m, patch=monkeypatch.setattr)
