"""The checks of Health that only the running app can make (D896), after those of the doctor: the sandbox of the builders, the folders the teams
work in, and the clock of the recurring work. No model is asked and nothing is started.

    app_checks(services, fresh=False) -> list[Check]        # sandbox, workdir, recurring"""
from collections.abc import Callable
from typing import Any

from sutra_app.connectors.workdir import WorkFolder
from sutra_app.ops.doctor import Check

__all__ = ["app_checks"]

NAMED = 3                  # how many are named before "and N more"


def _names(names: list[str]) -> str:
    return ", ".join(names[:NAMED]) + (f" and {len(names) - NAMED} more" if len(names) > NAMED else "")


def _sandbox(services: Any, fresh: bool) -> Check:
    from sutra_app.engine.api.sandbox import sandbox_view
    title = "Sandbox"
    if services.settings.offline:
        return Check("sandbox", title, "skip", "not checked (offline)")
    view = sandbox_view(services, fresh=fresh)
    if view["state"] == "ready":
        return Check("sandbox", title, "ok", view["reason"])
    if view["state"] == "off" or view["bypass"]["on"]:
        why = view["reason"] if view["state"] == "off" else "You chose to run without it on this computer."
        return Check("sandbox", title, "warn", f"{why} Builders run their commands on this computer without a fence", view["hint"])
    return Check("sandbox", title, "fail", f"{view['reason']} No builder can run commands", view["hint"])


def _workdir(services: Any, _fresh: bool) -> Check:
    title = "Working folder"
    store = WorkFolder(services.data_dir)
    problem = store.problem()
    if problem is not None:
        return Check("workdir", title, "fail", f"{store.stored()}: {problem}", "choose the folder again in Settings, Working folder")
    with services.db.read() as conn:
        teams = conn.execute("SELECT d.id, o.name FROM departments d JOIN org_nodes o ON o.id = d.id WHERE o.state = 'active' ORDER BY o.name").fetchall()
    lost = [t["name"] for t in teams if store.for_team(t["id"]).problem() is not None]
    if lost:
        return Check("workdir", title, "warn", f"the folder of {_names(lost)} cannot be used", "put it back, or choose another one in the menu of the project")
    return Check("workdir", title, "ok", f"{store.stored()} can be used" if store.stored() else "none chosen")


def _recurring(services: Any, _fresh: bool) -> Check:
    title = "Recurring work"
    rows = services.recurring.listing()
    if rows and not services.recurring.running:
        return Check("recurring", title, "fail", "the clock that starts it does not run", "close Sutra Pro and start it again")
    paused = [r for r in rows if not r.enabled and r.paused_reason]
    if paused:
        return Check("recurring", title, "warn", f"paused for {_names([r.dept_name for r in paused])}: {paused[0].paused_reason}",
                     "switch it on again in Settings, Recurring work")
    due = sorted(r.next_due_at for r in rows if r.next_due_at)
    return Check("recurring", title, "ok", f"{len(due)} on, next at {due[0]}" if due else "none is on" if rows else "none set up")


def app_checks(services: Any, fresh: bool = False) -> list[Check]:
    checks: list[tuple[str, str, Callable[[Any, bool], Check]]] = [
        ("sandbox", "Sandbox", _sandbox), ("workdir", "Working folder", _workdir), ("recurring", "Recurring work", _recurring)]
    out = []
    for check_id, title, check in checks:
        try:
            out.append(check(services, fresh))
        except Exception as exc:                                            # noqa: BLE001  (one check that breaks never hides the others)
            out.append(Check(check_id, title, "fail", f"the check crashed: {type(exc).__name__}: {str(exc)[:200]}", "report this; the other checks are still valid"))
    return out
