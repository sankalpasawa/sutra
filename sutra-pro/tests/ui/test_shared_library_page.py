"""The central library's line on the library page (D501, the page's E43): the real page in Chrome, against the fake backend.

Runs only with SUTRA_BROWSER=1. The fake backend has no shared library, so the app's answers are made up in the page. Every name and time is invented."""
from __future__ import annotations

import json

import pytest

from test_library_fixes import DEPT, library, shots_dir  # noqa: F401  (`library` is a fixture used by name)

browser_only = pytest.mark.browser
SYNCED = {"schema": "shared-library-status/1", "connected": True, "repo": "/made/up/shared.git", "last_synced": "2026-12-03T11:20:05", "last_ok": "2026-12-03T11:20:05",
          "commit": "a" * 40, "error": "", "items": [], "counts": {"taken": 2, "shared": 1, "refused": 1}}
AFTER = {**SYNCED, "last_synced": "2026-12-03T11:45:00", "last_ok": "2026-12-03T11:45:00", "commit": "b" * 40, "counts": {"taken": 3, "shared": 1, "refused": 1}}
STUB = """(() => { const real = window.fetch; window.__shared = []; window.__reloads = 0;
    const loaded = window.loadCatalog; window.loadCatalog = (...a) => { window.__reloads += 1; return loaded(...a); };
    window.fetch = (url, init) => { const u = String(url);
        if (!u.startsWith("/api/shared-library")) return real(url, init);
        window.__shared.push([u, (init || {}).method || "GET"]);
        const body = u.startsWith("/api/shared-library/sync") ? __AFTER__ : __SYNCED__;
        return new Promise(done => setTimeout(() => done(new Response(JSON.stringify(body), {status: 200, headers: {"Content-Type": "application/json"}})), u.includes("/sync") ? 300 : 0)); };
    return true; })()""".replace("__AFTER__", json.dumps(AFTER)).replace("__SYNCED__", json.dumps(SYNCED))
LINE = "document.querySelector('#pane-catalog #sharedlib')"


@browser_only
def test_with_no_shared_library_the_line_is_not_shown(library):  # noqa: F811
    page = library.open("templates", 1280, 700)
    page.b.wait_for("window.SharedLibrary !== undefined && SharedLibrary.state().started === true")
    assert page.js(f"[{LINE}.hidden, {LINE}.textContent, getComputedStyle({LINE}).display]") == [True, "", "none"]


@browser_only
def test_the_line_says_when_it_synced_and_sync_pulls_and_loads_the_catalog_again(library):  # noqa: F811
    page = library.open("templates", 1280, 700)
    page.b.wait_for("window.SharedLibrary !== undefined && SharedLibrary.state().started === true")
    assert page.js(STUB) is True
    page.js("SharedLibrary.ask()")
    page.b.wait_for(f"{LINE}.hidden === false")
    assert page.js(f"{LINE}.querySelector('[data-sharedwords]').textContent") == "Shared library: synced 3 Dec 2026, 11:20. 2 taken, 1 to view, 1 not taken."
    button = page.js(f"(() => {{ const b = {LINE}.querySelector('[data-sharedsync]'); return [b.textContent, b.className, b.disabled]; }})()")
    assert button == ["Sync", "ghost", False], "the page's own button"
    row = page.js(f"(() => {{ const r = {LINE}.getBoundingClientRect(), t = document.querySelector('#pane-catalog .cattools').getBoundingClientRect(); return [r.left >= t.left - 1, r.right <= t.right + 1, r.top >= t.top - 1, r.bottom <= t.bottom + 1]; }})()")
    assert row == [True, True, True, True], "the line is inside the tools row"
    assert page.js("document.documentElement.scrollWidth <= window.innerWidth"), "no sideways scroll at 1280x700"
    where = shots_dir()
    if where:
        page.b.shot(where / "shared-library-line-1280x700.png")
    page.b.click("#sharedlib [data-sharedsync]")
    page.b.wait_for(f"{LINE}.querySelector('[data-sharedsync]')?.disabled === true")
    assert page.js(f"{LINE}.querySelector('[data-sharedsync]').textContent") == "Syncing…"
    page.b.wait_for(f"({LINE}.querySelector('[data-sharedwords]')?.textContent || '').includes('11:45')")
    assert page.js(f"{LINE}.querySelector('[data-sharedwords]').textContent") == "Shared library: synced 3 Dec 2026, 11:45. 3 taken, 1 to view, 1 not taken."
    assert page.js("window.__shared") == [[f"/api/shared-library?dept={DEPT}", "GET"], [f"/api/shared-library/sync?dept={DEPT}", "POST"]]
    assert page.js("window.__reloads") == 1, "something new was taken: the page's catalog was read again"
    page.b.wait_for(f"!!{LINE} && {LINE}.hidden === false && !!{LINE}.querySelector('[data-sharedsync]') && {LINE}.querySelector('[data-sharedsync]').disabled === false")
    assert page.js(f"{LINE}.querySelector('[data-sharedwords]').textContent").startswith("Shared library: synced 3 Dec 2026, 11:45."), "the line is put back after the page drew its tools row again"


@browser_only
def test_the_line_fits_a_narrow_window(library):  # noqa: F811
    page = library.open("templates", 760, 700)
    page.b.wait_for("window.SharedLibrary !== undefined && SharedLibrary.state().started === true")
    page.js(STUB)
    page.js("SharedLibrary.ask()")
    page.b.wait_for(f"{LINE}.hidden === false")
    assert page.js(f"(() => {{ const r = {LINE}.getBoundingClientRect(), p = document.querySelector('#pane-catalog').getBoundingClientRect(); return r.right <= p.right + 1 && r.left >= p.left - 1; }})()")
