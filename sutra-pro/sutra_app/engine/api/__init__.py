"""The engine's FastAPI adapter: J2's 28 data routes at the root with `?dept=`, plus the two engine-settings routes
(work package E4, engine design 4.9, 7.1 and 7.2).

    mount(app, services)    the plug-in call of the orchestrator (ORCH 3.5): registers the routes ONCE
    build_router(services)  the same routes as an APIRouter, for tests

The adapter is thin: `views.py` holds the one implementation of the handlers, `ctx.py` says which team and run a request is
about, `reply.py` turns a `Reply` into a response (redaction, charset, the security headers and the generated-content sandbox).
It serves no page, no static file and no cookie, and has no default team: `sutra_app.ui` serves the pages (S3-web-01).
"""
import os as _os      # the local type store: exported before J2 is first imported, because `j2_types` reads it at import (patch P17, D163)
from pathlib import Path as _Path

from ..paths import default_data_dir as _default_data_dir

if not _os.environ.get("J2_TYPES_DIR"):
    _os.environ["J2_TYPES_DIR"] = str(_Path(_default_data_dir()) / "types")

from fastapi import APIRouter, FastAPI
from fastapi.routing import APIRoute

from . import agent_counters, artifact_files, audit_scores, commands, files, library, rawchat, run_output, run_panels, run_views, sandbox, settings, shared_library, state
from .. import shared_library as engine_shared
from .ctx import dept_dependency
from .ports import DeptLike, EngineServices
from .reply import EngineError, error_response

__all__ = ["mount", "build_router", "EngineServices", "DeptLike", "MOUNT_MARK"]

MOUNT_MARK = "sutra_engine_api_mounted"


def _route_class(redact):
    class EngineRoute(APIRoute):
        """Turns a refusal raised by a dependency or a view (`EngineError`) into its own response, with the same headers."""

        def get_route_handler(self):
            original = super().get_route_handler()

            async def handler(request):
                try:
                    return await original(request)
                except EngineError as exc:
                    return error_response(exc, redact)
            return handler

    return EngineRoute


def build_router(services) -> APIRouter:
    router = APIRouter(route_class=_route_class(services.redact))
    dept_dep = dept_dependency(services)
    for module in (state, run_views, library, files, commands):
        module.add_routes(router, services, dept_dep)
    rawchat.add_routes(router, services, dept_dep)        # Sutra's own: the Raw AI chat debugger (/api/calls, /api/agent-live)
    run_output.add_routes(router, services, dept_dep)     # Sutra's own: what a real run left (P49, D464: /api/run-output...)
    artifact_files.add_routes(router, services, dept_dep) # Sutra's own: an artifact's routes on the library page (D500: /api/artifact/program, /open, /folder)
    shared_library.add_routes(router, services, dept_dep) # Sutra's own: the central library's Shared layer (D501: /api/shared-library, /sync)
    audit_scores.add_routes(router, services, dept_dep)   # Sutra's own: what the judge and Audit scored, read from the run's files (D569: /api/audit-scores)
    agent_counters.add_routes(router, services, dept_dep) # Sutra's own: what the function agents did, counted from the run's files (D578: /api/agent-counters)
    run_panels.add_routes(router, services, dept_dep)     # Sutra's own: one workflow in detail, and what the team decided without asking (D896: /api/workflow, /api/decisions, /api/your-file)
    settings.add_routes(router, services)
    sandbox.add_routes(router, services)                  # Sutra's own: the sandbox's live state, its one-time setup on a click (D571: /api/engine/sandbox)
    return router


def mount(app: FastAPI, services: EngineServices) -> None:
    if getattr(app.state, MOUNT_MARK, False):
        raise RuntimeError("the engine routes are already mounted on this app")
    app.include_router(build_router(services))
    setattr(app.state, MOUNT_MARK, True)
    sandbox.bind_launcher(services)                 # D574: the launcher asks the owner's "run without the sandbox" switch before each engine start; nothing else sets J2_SANDBOX
    # D501: with a shared library set, pull it once now, in the background; the app never waits for it and never fails on it
    engine_shared.sync_soon(str(services.data_dir), shared_library.library_of(services))
