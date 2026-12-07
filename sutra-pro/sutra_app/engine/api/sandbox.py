"""The sandbox as the owner sees it (D571): what is true now, the one-time setup on a click, and the answer to the setup question.

    GET  /api/engine/sandbox[?fresh=1]   {schema, platform, state, reason, hint, setup_possible, setup, prompt, builder_note}   (a read, no token)
    POST /api/engine/sandbox/setup       {the same body}   202 when it started, 200 when it already runs or nothing is to do   (token)
    PUT  /api/engine/sandbox/prompt      {"answer": "not_now"} -> the same body                                                    (token)

`state` is `ready`, `needs_setup` (Windows: srt-win is there, the sandbox user is not), `broken` or `off` (J2_SANDBOX=0 or offline); `reason` is one
plain sentence; `hint` the way out in plain words; `setup_possible` is true only on Windows in `needs_setup` when setup could work on this PC (the
Secondary Logon service is on and no setup failed with "this PC does not allow it"). `setup` is `{phase, sentence, exit}`: phase `idle`, `running`,
`done`, `cancelled`, `blocked` or `failed`, and what to read to the owner. `prompt` is `ask` until the owner says "Not now", then `not_now`: the
answer is kept in the `meta` table (key `sandbox_setup_prompt`), so it survives a reload and an update. `fresh=1` asks srt-win again (the "Check
again" button). `builder_note` is "Builder commands on this PC are not fenced." on Windows, null elsewhere.

The setup is never started by the server on its own: the POST is the owner's click, it runs `srt.mjs windows-install` once in the background (one
UAC prompt; the server runs as the user, so the prompt shows on the owner's desktop) and the GET reports how it ends. A setup that ended with
"this PC does not allow it" is kept (`sandbox_setup_blocked`), so the question is never asked again on a PC that cannot say yes; one that was
cancelled at the Windows prompt counts as "Not now". Errors are the envelope `{error: {code, message, details}}`.
"""
import logging
import os
import sys
from typing import Any, Optional

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from .. import llm, winsandbox
from ..spec import EngineSettings, SettingsError, read_settings_file
from .commands import read_json_body
from .reply import EngineError, envelope, json_reply, to_response, validation
from .settings import settings_file

__all__ = ["add_routes", "sandbox_view", "SCHEMA", "PROMPT_KEY", "BLOCKED_KEY"]

log = logging.getLogger(__name__)
SCHEMA = "engine-sandbox/1"
PROMPT_KEY = "sandbox_setup_prompt"        # `meta`: "not_now" once the owner said so (or cancelled the Windows prompt)
BLOCKED_KEY = "sandbox_setup_blocked"      # `meta`: the sentence of a setup this PC refused
ANSWERS = ("not_now",)


def _db(services: Any):
    db = getattr(services, "db", None)
    if db is None:
        raise EngineError(503, envelope("unavailable", "The answer cannot be kept: the app's store is not open"))
    return db


def _meta_get(services: Any, key: str) -> Optional[str]:
    db = getattr(services, "db", None)
    if db is None:
        return None
    row = db.conn().execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return None if row is None else str(row[0])


def _meta_set(services: Any, key: str, value: str) -> None:
    with _db(services).tx() as tx:
        tx.conn.execute("INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, value))


def _meta_delete(services: Any, key: str) -> None:
    with _db(services).tx() as tx:
        tx.conn.execute("DELETE FROM meta WHERE key = ?", (key,))


def live_state(services: Any) -> llm.SandboxState:
    """The sandbox decision a new run would take: the process environment and `data/engine.json` layered as the host does (the J2_SANDBOX
    setting), offline as the app was started."""
    try:
        engine = EngineSettings.layered(os.environ, read_settings_file(settings_file(services.data_dir, None)) or {}, None, {})
        forced = engine.sandbox
    except (SettingsError, OSError):
        forced = None
    offline = getattr(getattr(services, "settings", None), "offline", None)
    return llm.sandbox_state(mock=None if offline is None else bool(offline), environ={} if forced is None else {"J2_SANDBOX": str(int(forced))})


def sandbox_view(services: Any, *, fresh: bool = False) -> dict:
    """The body of the three routes: the state now, the setup's progress, the owner's answer."""
    if fresh:
        winsandbox.reset_cache()
    state = live_state(services)
    windows = winsandbox.is_windows()
    blocked = _meta_get(services, BLOCKED_KEY) if windows else None
    possible = bool(state.setup_possible and state.state == "needs_setup" and not blocked)
    reason, hint = state.reason, state.hint
    if windows and state.state == "needs_setup" and blocked:
        reason, hint = f"{winsandbox.WORDS['needs_setup']} {blocked}", llm.CHECK_HINT
    return {"schema": SCHEMA, "platform": "win32" if windows else sys.platform, "state": state.state, "reason": reason, "hint": hint,
            "setup_possible": possible, "setup": winsandbox.SETUP.snapshot(),
            "prompt": "not_now" if _meta_get(services, PROMPT_KEY) == "not_now" else "ask",
            "builder_note": winsandbox.BUILDER_NOTE if windows else None}


def _refuse(status: int, code: str, message: str) -> EngineError:
    return EngineError(status, envelope(code, message))


def start_setup(services: Any) -> tuple[int, dict]:
    """The POST: (status, body). Starts `windows-install` once, in the background; nothing else ever does."""
    if not winsandbox.is_windows():
        raise _refuse(409, "not_windows", "The one-time setup is only for Windows; this computer does not need it.")
    view = sandbox_view(services)
    if view["setup"]["phase"] == "running" or view["state"] == "ready":
        return 200, view
    if view["state"] != "needs_setup":
        raise _refuse(409, "setup_not_available", view["reason"])
    if not view["setup_possible"]:
        raise _refuse(409, "setup_not_possible", view["reason"])
    command = llm.sandbox_setup_command()
    if isinstance(command, str):
        raise _refuse(409, "setup_not_available", f"The sandbox setup cannot start: {command}.")

    def finished(outcome: winsandbox.SetupOutcome) -> None:
        try:
            if outcome.phase == "blocked":
                _meta_set(services, BLOCKED_KEY, outcome.sentence)
            elif outcome.phase == "cancelled":
                _meta_set(services, PROMPT_KEY, "not_now")      # a Yes cancelled at the Windows prompt counts as "Not now"
            elif outcome.phase == "done":
                _meta_delete(services, BLOCKED_KEY)
        except Exception:  # noqa: BLE001  (the owner reads the outcome from the setup itself; a failed note must not hide it)
            log.warning("could not keep the outcome of the sandbox setup", exc_info=True)

    argv, env = command
    started = winsandbox.SETUP.start(argv, env, finished)
    return (202 if started else 200), sandbox_view(services)


def add_routes(router: APIRouter, services) -> None:
    @router.get("/api/engine/sandbox", response_class=Response)
    def sandbox_get(fresh: int = 0) -> Response:
        return to_response(json_reply(sandbox_view(services, fresh=bool(fresh))), services.redact)

    @router.post("/api/engine/sandbox/setup", dependencies=[Depends(services.require_token)], response_class=Response)
    def sandbox_setup() -> Response:
        status, body = start_setup(services)
        return to_response(json_reply(body, status), services.redact)

    @router.put("/api/engine/sandbox/prompt", dependencies=[Depends(services.require_token)], response_class=Response)
    async def sandbox_prompt(request: Request) -> Response:
        body = await read_json_body(request)
        answer = body.get("answer") if isinstance(body, dict) else None
        if answer not in ANSWERS or set(body) != {"answer"}:
            raise validation([{"path": "answer", "code": "not_an_answer", "message": f"answer must be one of: {', '.join(ANSWERS)}"}])

        def work() -> Response:
            _meta_set(services, PROMPT_KEY, answer)
            return to_response(json_reply(sandbox_view(services)), services.redact)
        return await run_in_threadpool(work)
