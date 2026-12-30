"""The owner's projects (named projects, D426): make, rename and delete (hide) a team without a model call. Every route takes the token.

    POST   /api/teams            {name, folder?, access?: "edit"|"read"}  -> 201 {team: DepartmentOut, folder, access}
    PATCH  /api/teams/{dept_id}  {name}                                   -> 200 DepartmentOut
    DELETE /api/teams/{dept_id}                                           -> 200 {"hidden": true}
    GET    /api/teams/last                                                -> {dept}   the project last picked on Attention, "" for Let Sutra choose
    PUT    /api/teams/last       {dept}                                   -> {dept}
    GET    /api/teams/{dept_id}/archive[?run=j2-...]                      -> a zip         every file of the team's run that its Files tab lists (the current run, or the saved `run`); 404 when there is none. A read: no token
    GET    /api/teams/folders                                             -> [{team_id, name, path, access, usable}]   every project that has a folder of its own, by name; a read
    GET    /api/teams/{dept_id}/folder                                    -> {path}        the team's own folder as `~/...` (or as it is outside the home folder), "" when it has none; a read
    PUT    /api/teams/{dept_id}/folder       {access: edit|read}          -> {access}      what the team may do in that folder; 409 while it works, 422 for a project with no folder of its own
    GET    /api/teams/{dept_id}/file-path?name=<file>[&run=j2-...]        -> {path}        where one file of the run's own list is on this computer, a full real path; 404 for a file `GET /api/artifact` would not serve.
                                                                                           A read (D570: the desktop app's "Open in default app" sends this path to the app, which checks it again)

A project made here is its own world (D564): its first request is sent with `POST /api/projects {team_id}`, which plans it inside that team alone (the planner sees only the owner's words and the team's name and
purpose), and its chats are told neither the owner's standing notes nor the names of other projects (a `pworld:<dept>` flag is written with the team). The project's own rules are its instructions (D451).

A refusal names the field it is about in `details.field` (`name` or `folder`) so the Create project box shows it under that field.
`/api/teams/{dept}/agents` (agent_chats.py) is another route under the same prefix; `/api/projects` belongs to SUTRA_NODES_V1.
"""
import os
from typing import Any, Optional

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from sutra_app.engine.api.ctx import RUN_PARAM_RE, current_ref, run_dir_of
from sutra_app.engine.spec import DEPT_ID_RE
from sutra_app.orchestrator.api.deps import RedactedJSONResponse, require_token, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.errors import NotFound
from sutra_app.orchestrator.team_archive import archive_of, real_path_of, tilde
from sutra_app.orchestrator.team_admin import TeamAdmin, team_admin_of

__all__ = ["router", "build_router"]


class TeamIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(max_length=2000)                     # the 80-character rule is TeamAdmin's, with the sentence the owner reads
    folder: Optional[str] = Field(None, max_length=1100)
    access: str = Field("edit", max_length=8)


class RenameIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(max_length=2000)


class AccessIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    access: str = Field(max_length=8)


class PickIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dept: str = Field(max_length=40)


def _admin(request: Request) -> TeamAdmin:
    return team_admin_of(services_of(request))


def _json(request: Request, data: Any, status: int = 200) -> RedactedJSONResponse:
    scrub = getattr(services_of(request).redact, "scrub", None)
    return RedactedJSONResponse(status_code=status, content=scrub(data) if callable(scrub) else data)


def build_router() -> APIRouter:
    router = APIRouter(prefix="/api/teams", tags=["teams"])
    guard = [Depends(require_token)]

    @router.post("", summary="Make a project (a team and its folder)", dependencies=guard)
    async def post_team(request: Request, body: TeamIn) -> RedactedJSONResponse:
        made = await run_blocking(_admin(request).create, body.name, body.folder or None, body.access)
        return _json(request, {"team": made.team.model_dump(mode="json"), "folder": made.folder, "access": made.access}, 201)

    @router.get("/last", summary="The project last picked on Attention (\"\" = Let Sutra choose)")
    async def get_last(request: Request) -> RedactedJSONResponse:
        return _json(request, {"dept": await run_blocking(_admin(request).last_pick)})

    @router.put("/last", summary="Keep the project picked on Attention", dependencies=guard)
    async def put_last(request: Request, body: PickIn) -> RedactedJSONResponse:
        return _json(request, {"dept": await run_blocking(_admin(request).set_last_pick, body.dept)})

    @router.get("/folders", summary="The projects that have a folder of their own, and what each team may do in it")
    async def get_folders(request: Request) -> RedactedJSONResponse:
        services = services_of(request)

        def read() -> list[dict[str, Any]]:
            home, out = os.path.expanduser("~"), []
            for team in services.departments.listing():
                store = _admin(request).folders.for_team(team.id)
                stored = store.stored()
                if stored is not None:
                    out.append({"team_id": team.id, "name": team.name, "path": tilde(stored, home), "access": store.stored_access(), "usable": store.get() is not None})
            return sorted(out, key=lambda row: (row["name"].lower(), row["team_id"]))
        return _json(request, await run_blocking(read))

    @router.patch("/{dept_id}", summary="Rename a project", dependencies=guard)
    async def patch_team(request: Request, body: RenameIn, dept_id: str = Path(pattern=DEPT_ID_RE)) -> RedactedJSONResponse:
        team = await run_blocking(_admin(request).rename, dept_id, body.name)
        return _json(request, team.model_dump(mode="json"))

    @router.delete("/{dept_id}", summary="Delete (hide) a project; its runs and files stay", dependencies=guard)
    async def delete_team(request: Request, dept_id: str = Path(pattern=DEPT_ID_RE)) -> RedactedJSONResponse:
        await run_blocking(_admin(request).hide, dept_id)
        return _json(request, {"hidden": True})

    @router.get("/{dept_id}/archive", summary="Every file the team made, as one zip")
    async def get_archive(request: Request, dept_id: str = Path(pattern=DEPT_ID_RE), run: Optional[str] = Query(None, pattern=RUN_PARAM_RE)) -> Response:
        services = services_of(request)

        def build() -> tuple[bytes, int]:
            if services.department(dept_id) is None:
                raise NotFound("that project")
            ref = services.resolve_run(run, dept_id) if run else current_ref(services, dept_id)      # the run the page shows: `?run=` a saved one, else the current one (none after a reset)
            folder = run_dir_of(services, dept_id, ref) if ref is not None and ref.dept_id == dept_id else None
            made = archive_of(folder, services.redact)
            if not made.names:
                raise NotFound("a file of that project")
            return made.data, made.skipped
        data, skipped = await run_blocking(build)
        return Response(content=data, media_type="application/zip", headers={
            "Content-Disposition": f'attachment; filename="{dept_id}-files.zip"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "X-Archive-Skipped": str(skipped)})

    @router.get("/{dept_id}/file-path", summary="Where one file the team made is on this computer")
    async def get_file_path(request: Request, dept_id: str = Path(pattern=DEPT_ID_RE), name: str = Query(min_length=1, max_length=500),
                            run: Optional[str] = Query(None, pattern=RUN_PARAM_RE)) -> RedactedJSONResponse:
        services = services_of(request)

        def read() -> str:
            if services.department(dept_id) is None:
                raise NotFound("that project")
            ref = services.resolve_run(run, dept_id) if run else current_ref(services, dept_id)
            folder = run_dir_of(services, dept_id, ref) if ref is not None and ref.dept_id == dept_id else None
            found = real_path_of(folder, name)
            if found is None:
                raise NotFound("a file of that project")
            return found
        return _json(request, {"path": await run_blocking(read)})

    @router.get("/{dept_id}/folder", summary="The project's own folder, written ~/...")
    async def get_folder(request: Request, dept_id: str = Path(pattern=DEPT_ID_RE)) -> RedactedJSONResponse:
        services = services_of(request)

        def read() -> str:
            if services.department(dept_id) is None:
                raise NotFound("that project")
            found = _admin(request).folders.for_team(dept_id).get()
            return tilde(found, os.path.expanduser("~")) if found else ""
        return _json(request, {"path": await run_blocking(read)})

    @router.put("/{dept_id}/folder", summary="Change what the team may do in the project's own folder", dependencies=guard)
    async def put_folder(request: Request, body: AccessIn, dept_id: str = Path(pattern=DEPT_ID_RE)) -> RedactedJSONResponse:
        return _json(request, {"access": await run_blocking(_admin(request).set_access, dept_id, body.access)})

    return router


router = build_router()
