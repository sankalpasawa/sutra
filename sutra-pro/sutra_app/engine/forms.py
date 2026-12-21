"""J2's two file form words, spelled in one place (D188, rule R-2; J2 sync 7, D241).

D780: there are no forms any more (artifacts/types.json is gone): every run builds a folder; only a host output that brings its own
sections (the project report) is a document. The rest of this note is history. An output type had a form. Two make one file: `page` (a site) and `document` (a written artifact). Since J2 sync 7 the forms are data only
(`forms` in `artifacts/types.json`, read by `j2_types.forms()`; J2 no longer has a `FORMS` constant), and a form may make a folder instead
(`"output": "folder"`, J2's `agent` form: a builder writes files with its tools). The engine layer needs the two file words to ask "is this a
document?" and nowhere else. `is_document(info)` takes the entry of a type as J2 returns it (`j2_types.info(name)`), so no type is named: the
form decides. `check_forms(j2_types)` proves J2 still has these two forms and that every other form makes a folder, which J2 builds only with
builder tools on (`j2_realization.type_list`; the engine's `llm.tools_on`, D245: on live with the Claude CLI); `capabilities.register(j2)` calls it,
where J2 is already loaded and its environment is set (J2 reads some constants from the environment when it is imported, so this module imports
nothing of J2 itself). A third file form in J2 stops the engine at registration by name instead of being quietly treated as a page.
"""
from collections.abc import Mapping

__all__ = ["PAGE", "DOCUMENT", "FOLDER", "is_document", "is_page", "check_forms"]

PAGE = "page"
DOCUMENT = "document"
FOLDER = "folder"          # the `output` of a form whose builder writes a folder with its tools (J2 sync 7)


def is_document(info) -> bool:
    """True when the type entry (`j2_types.info(name)`) has the document form."""
    return isinstance(info, Mapping) and info.get("form") == DOCUMENT


def is_page(info) -> bool:
    return isinstance(info, Mapping) and info.get("form") == PAGE


def check_forms(j2_types) -> None:
    """D780: there are no forms to check. Every run builds on one path (a folder); only a host output that brings its own sections is a
    document (`is_document`). Kept so `capabilities.register` keeps its order of steps."""
    return None
