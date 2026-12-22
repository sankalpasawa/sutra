"""The catalog: the library page's data (engine design 7.1; J2 sync 4, D141).

`/api/catalog` is a team route over the one global library (D26): the team in `?dept=` picks the page that asks and the Artifacts shelf,
which lists that team's finished runs only (J2 sync 6, D184), with the passed outputs of the library (D472). The library package's schema
routes live at `/api/schemas` (D79). D785: rows 10 to 12 (`/api/library`, `/api/library/{artifact}/{section}/{slug}/{version}`) and
`/api/run-template`, `/api/run-templates` went with the template library."""
from fastapi import APIRouter

from .ctx import add_get

__all__ = ["ROUTES", "add_routes"]

ROUTES = (("/api/catalog", "catalog"),)


def add_routes(router: APIRouter, services, dept_dep) -> None:
    for path, name in ROUTES:
        add_get(router, services, dept_dep, path, name)
