"""The Vault routes (SUTRA_VAULT_V1): an Obsidian-style, READ-ONLY view of what the agents wrote. Mounted by `create_app` only while the flag is on: with it off none of
these paths exists (404 from the framework, before anything else), and this module is not even imported. Every route is a GET; there is no write endpoint, so no
token is needed or checked, as for every read of the app.

    GET /api/vault/tree                          -> the department > run > document tree, `unfiled`, `library` (what an agent made), `notes` and `transcripts`, bounded (`truncated`)
    GET /api/vault/doc?path=                     -> one note: `content` (markdown), `filing`, `frontmatter`, `meta`, `linked_from`
    GET /api/vault/search?q=[&offset=0&limit=20] -> `documents` (one page: title hits before body hits, newest first, server-built plain-text snippets), `records`
                                                    (departments and runs: the same `offset` and `limit` page them), `counts` (the whole numbers of both), `truncated`
                                                    (more documents or records follow this page)
    GET /api/vault/library?kind=template|skill[&origin=base,starter,agent&q=&offset=0&limit=24]
                                                 -> `items`, `total`, `offset`, `limit`, `counts`, `truncated`: only what the server can prove an agent made (`agent`)
                                                    or that is built in (`base`, `starter`); the mock and the unproven are counted in `counts`, never listed; only an
                                                    `agent` item has a `made_by`; `truncated` says versions beyond the listing cap were left out. Every item has `mtime` and
                                                    `reused` (how many runs, other than the one that made it, used the template: counted once per build from the runs'
                                                    `extends` relations and the version's own record, never per request; always 0 for a skill, as no run records which skill it
                                                    used); a template also has `fields` (how many its record lists, a generic across its
                                                    sections) and `extends` (the id of the template it extends), each null when the record says none; `about` (what it is for),
                                                    and `uses`, `checked` and `passed` (the workflows that used it, those that ended, those that passed)
                                                    A skill page takes `standing=proven|provisional|dropped` too, and `counts` says how many of each there are
    GET /api/vault/skill?name=                   -> one workflow skill whole: its item, `versions`, `uses` (the newest 100, of `use_total`) and its last `test`
    GET /api/vault/resolve?ref=[&source=]        -> `{target: {type: doc|department|run|agent, ...}, also?}`: a path, a `[[name]]`, a department, a run id or a typed ref
    GET /api/vault/filing?path=                  -> where the note is filed: department, run, builder
    GET /api/vault/links?path=                   -> `outgoing` (wikilinks and typed relations), `backlinks` with a quote, the note's `run` with its transcripts
    GET /api/vault/graph?scope=local&path=[&depth=1..3]
    GET /api/vault/graph?scope=global[&expand=<group>]   -> `nodes`, `edges`; clustered above a cap, `expand` opens one group; a note the tree, the search and the Library
                                                    hide (a mock demo, a built-in or unproven template, a practice pack) is no node and has no edge

A note is named by its vault path (the data-relative path of its file; generated notes have a path of their own: `library/...`, `notes/...`, `transcripts/...`); a record
(a department, a run, a builder) is named by its ref. Errors are the app's envelope `{error: {code, message, details}}`; a missing, malformed or escaping path is the
same plain `not_found`, and `details.kind` says `not_found` or `mismatch` (listed by the run, gone from disk). No endpoint writes, and nothing is stored.
"""
import threading
from typing import Literal

from fastapi import APIRouter, Depends, FastAPI, Query, Request

from sutra_app.orchestrator.api.deps import RedactedJSONResponse, services_of
from sutra_app.orchestrator.db import run_blocking
from sutra_app.orchestrator.errors import AppError
from sutra_app.orchestrator.vault.service import VaultService
from sutra_app.orchestrator.vault.transcripts import default_projects_dir

__all__ = ["build_router", "service_of", "FLAG"]

FLAG = "SUTRA_VAULT_V1"
_BUILD = threading.Lock()


async def vault_enabled(request: Request) -> None:
    """The flag, read from the settings on every request. Off: a typed 404 with the hint (the route is not mounted at all unless the flag is on, so this
    is the second line, for a server whose settings changed under a mounted router)."""
    if not services_of(request).settings.vault_v1:
        raise AppError("not_found", f"the vault is off: set {FLAG}=1", {"kind": "not_found", "flag": FLAG})


def service_of(app: FastAPI) -> VaultService:
    """The one Vault service of the app, made the first time something asks for it."""
    state = app.state
    found = getattr(state, "vault", None)
    if found is None:
        with _BUILD:
            found = getattr(state, "vault", None)
            if found is None:
                services = state.services
                found = VaultService(services.db, services.settings.data_dir, projects_dir=default_projects_dir())
                state.vault = found
    return found


def _service(request: Request) -> VaultService:
    return service_of(request.app)


def _json(request: Request, data: object) -> RedactedJSONResponse:
    scrub = getattr(services_of(request).redact, "scrub", None)
    return RedactedJSONResponse(content=scrub(data) if callable(scrub) else data)


def build_router() -> APIRouter:
    router = APIRouter(prefix="/api/vault", tags=["vault"], dependencies=[Depends(vault_enabled)])

    @router.get("/tree", summary="The vault tree: departments, runs, documents, the library, the owner's notes and the transcripts")
    async def tree(request: Request) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).tree()))

    @router.get("/doc", summary="One note, with its text, its filing and its first backlinks")
    async def doc(request: Request, path: str = Query("", max_length=1000)) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).doc(path)))

    @router.get("/search", summary="Notes by title, then by body")
    async def search(request: Request, q: str = Query("", max_length=300), offset: int = Query(0, ge=0, le=100000),
                     limit: int = Query(20, ge=1, le=50)) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).search(q, offset, limit)))

    @router.get("/library", summary="The templates or skills an agent made, or that are built in, one page at a time")
    async def library(request: Request, kind: Literal["template", "skill"] = Query("template"), origin: str = Query("", max_length=60), q: str = Query("", max_length=300),
                      offset: int = Query(0, ge=0, le=100000), limit: int = Query(24, ge=1, le=100),
                      standing: Literal["", "proven", "provisional", "dropped"] = Query("")) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).library(kind, origin, q, offset, limit, standing or None)))

    @router.get("/skill", summary="One workflow skill whole: its versions, its uses and its last test")
    async def skill(request: Request, name: str = Query(..., min_length=1, max_length=200)) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).skill(name)))

    @router.get("/template", summary="One template whole: its fields, rules, versions and every run that used it (D805)")
    async def template(request: Request, entry: str = Query(..., min_length=1, max_length=300),
                       family: str = Query("", max_length=300)) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).template(entry, family or None)))

    @router.get("/resolve", summary="A path, a [[name]], a department, a run or a typed ref to a typed target")
    async def resolve(request: Request, ref: str = Query("", max_length=1000), link: str = Query("", max_length=1000),
                      source: str | None = Query(None, max_length=1000)) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).resolve(ref or link, source)))

    @router.get("/filing", summary="Where a note is filed: department, run, builder")
    async def filing(request: Request, path: str = Query("", max_length=1000)) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).filing(path)))

    @router.get("/links", summary="A note's outgoing links and its backlinks")
    async def links(request: Request, path: str = Query("", max_length=1000)) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).links(path)))

    @router.get("/graph", summary="The local graph of a note, or the global graph")
    async def graph(request: Request, path: str = Query("", max_length=1000), scope: Literal["local", "global"] = Query("local"),
                    depth: int = Query(1, ge=1, le=3), expand: str | None = Query(None, max_length=200)) -> RedactedJSONResponse:
        return _json(request, await run_blocking(lambda: _service(request).graph(path, scope, depth, expand)))

    return router
