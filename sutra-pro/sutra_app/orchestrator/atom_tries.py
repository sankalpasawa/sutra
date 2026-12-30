"""How the checks of one step went (D896): counted, for the lines of the work log, and try by try, for the step that is open.

    count(built, turned)               -> AtomChecks | None      # of the last try, from the two shapes a body keeps its checks in
    read_tries(conn, data_dir, atom)   -> list[AtomTry]          # the first try first

A function's atom keeps every result of every try. A builder's atom keeps its last try only; the earlier ones stand in the run folder, in
receipts.jsonl. A try that no record speaks of is there without a result and without a reason. Nothing is written."""
import json
import sqlite3
from collections.abc import Iterable, Mapping
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sutra_app.orchestrator.ids import iso_z
from sutra_app.orchestrator.models import AtomChecks, AtomOut, AtomTry

__all__ = ["count", "read_tries"]

DEFERRED = "deferred:"            # the check waits for the end of the turn, so this try says nothing about it
REASON = 500
Found = tuple[str, bool | None, str]          # a check, whether it passed (None: it did not run), and what it found


def _dicts(v: Any) -> list[dict[str, Any]]:
    return [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []


def _of_result(check: Mapping[str, Any], result: Mapping[str, Any] | None) -> Found:
    said = str((result or {}).get("evidence") or "")
    waits = result is None or not isinstance(result.get("exit_code"), int) or said.startswith(DEFERRED)
    return str(check.get("text") or check.get("template") or ""), None if waits else result["exit_code"] == 0, said


def _built(verification: Any) -> list[Found]:
    return [(str(c.get("check") or c.get("method") or ""), c["met"] if isinstance(c.get("met"), bool) else None, str(c.get("evidence") or ""))
            for c in _dicts(verification)]


def _turned(checks: Any, attempt: int | None = None) -> list[Found]:
    """The results of one try, or the last result of each check."""
    out = []
    for c in _dicts(checks):
        mine = [r for r in _dicts(c.get("results")) if attempt is None or r.get("attempt") == attempt]
        out.append(_of_result(c, mine[-1] if mine else None))
    return out


def _counts(found: list[Found]) -> AtomChecks | None:
    ran = [met for _, met, _ in found if met is not None]
    return AtomChecks(passed=sum(ran), run=len(ran), all=len(found)) if ran else None


def count(built: Any, turned: Any) -> AtomChecks | None:
    """None when no check ran."""
    return _counts(_built(built) or _turned(turned))


def _try(no: int, found: list[Found], at: str | None) -> AtomTry:
    counts = _counts(found)
    bad = next(((name, said) for name, met, said in found if met is False), None)
    passed = None if counts is None else counts.passed == counts.run
    return AtomTry(no=no, passed=passed, checks=counts, check=bad[0][:200] if bad else "", reason=bad[1][:REASON] if bad else "", at=at)


def _utc(local: Any) -> str | None:
    """The engine writes the clock of this computer without a zone."""
    try:
        return datetime.fromisoformat(str(local)).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (ValueError, OSError, OverflowError):
        return None


def _receipts(path: Path, atom: str) -> Iterable[dict[str, Any]]:
    try:
        with path.open(encoding="utf-8", errors="replace") as lines:
            for line in lines:
                if atom not in line:
                    continue
                try:
                    row = json.loads(line)
                except ValueError:
                    continue                                                # a line that is still being written
                if isinstance(row, dict) and row.get("atom") == atom and isinstance(row.get("check"), str) and isinstance(row.get("attempt"), int):
                    yield row
    except OSError:
        return


def _run_folder(conn: sqlite3.Connection, data_dir: Path, atom: AtomOut) -> tuple[Path, str] | None:
    run, _, name = atom.id.partition(":")
    row = conn.execute("SELECT t.run_id, d.home_dir FROM tasks t JOIN departments d ON d.id = t.dept_id WHERE t.id = ?", (atom.task_id,)).fetchone()
    return (data_dir / row["home_dir"] / "runs" / run, name) if row and row["run_id"] == run and row["home_dir"] and name else None


def read_tries(conn: sqlite3.Connection, data_dir: Path, atom: AtomOut) -> list[AtomTry]:
    if atom.schema_ == "work-atom/0.3":
        checks = (atom.body.get("verify") or {}).get("checks")
        ends = {r["attempt"]: r["ts"] for c in _dicts(checks) for r in _dicts(c.get("results")) if isinstance(r.get("attempt"), int) and isinstance(r.get("ts"), int)}
        return [_try(no, _turned(checks, no), iso_z(ends[no]) if no in ends else None) for no in range(1, atom.attempt + 1)]
    kept: dict[int, dict[str, dict[str, Any]]] = {}
    where = _run_folder(conn, Path(data_dir), atom) if atom.attempt > 1 else None
    for r in _receipts(where[0] / "receipts.jsonl", where[1]) if where else ():
        kept.setdefault(r["attempt"], {})[r["check"]] = r                   # a check that ran again on the same try counts with its last result
    out = []
    for no in range(1, atom.attempt):
        rows = list(kept.get(no, {}).values())
        out.append(_try(no, [(r["check"], r["pass"] if isinstance(r.get("pass"), bool) else None, str(r.get("evidence") or "")) for r in rows],
                        _utc(rows[-1].get("t")) if rows else None))
    return [*out, _try(atom.attempt, _built(atom.body.get("verification")), atom.ts_closed)] if atom.attempt else out
