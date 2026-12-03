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


# ---- sharing one item (the page's E44) -----------------------------------------------------------------------------------------
from test_library_fixes import PROGRAM_RUN, pick  # noqa: E402

SEEN = {"ok": True, "kind": "program", "key": "program/made-up-program", "name": "made-up-program", "version": 1, "digest": "d" * 64,
        "files": [{"path": "files/main.py", "bytes": 120}, {"path": "files/test_main.py", "bytes": 90}], "left_out": ["data.json", "picture.png"], "findings": [],
        "refusal": "", "already": None, "branch": "share/program-made-up-program-v1"}
REFUSED = {**SEEN, "ok": False, "refusal": "files/main.py, line 3: an email address", "findings": [{"file": "files/main.py", "line": 3, "rule": "email", "words": "an email address"}]}
DONE = {**SEEN, "branch": "share/program-made-up-program-v1", "pr": "https://github.com/made-up/library/pull/7", "note": ""}
SHARE_STUB = """(() => { const real = window.fetch; window.__posts = []; window.__check = __SEEN__;
    window.fetch = (url, init) => { const u = String(url);
        if (!u.startsWith("/api/shared-library")) return real(url, init);
        const answer = body => Promise.resolve(new Response(JSON.stringify(body), {status: 200, headers: {"Content-Type": "application/json"}}));
        if (u.startsWith("/api/shared-library/share")) { window.__posts.push([u, (init || {}).method, JSON.parse((init || {}).body)]);
            return answer(u.startsWith("/api/shared-library/share/check") ? window.__check : __DONE__); }
        return answer(__SYNCED__); };
    return true; })()""".replace("__SEEN__", json.dumps(SEEN)).replace("__DONE__", json.dumps(DONE)).replace("__SYNCED__", json.dumps(SYNCED))
SHARE = "document.querySelector('#catbody [data-share=\"program\"]')"
BOX = "document.querySelector('#catbody [data-sharebox]')"


def open_shared_program(library):  # noqa: F811
    page = library.open("artifacts", 1280, 700)
    page.b.wait_for("window.SharedLibrary !== undefined && SharedLibrary.state().started === true")
    pick(page, "Made-up program")
    return page


@browser_only
def test_the_share_buttons_are_hidden_until_a_shared_library_is_set(library):  # noqa: F811
    page = open_shared_program(library)
    assert page.js(f"[!!{SHARE}, {SHARE}.hidden, getComputedStyle({SHARE}).display]") == [True, True, "none"]
    assert page.js(SHARE_STUB) is True
    page.js("SharedLibrary.ask()")
    page.b.wait_for(f"{SHARE}.hidden === false")
    assert page.js(f"[{SHARE}.textContent, {SHARE}.className, {SHARE}.dataset.sharerun]") == ["Share", "ghost", PROGRAM_RUN]
    pick(page, "Made-up artifact 9")                                # an artifact that is one file, not a folder a run built: nothing to share
    assert page.js("document.querySelector('#catbody [data-share]')") is None
    pick(page, "Made-up program")
    page.b.wait_for(f"!!{SHARE} && {SHARE}.hidden === false")       # the page drew the pane again: the button is shown again


@browser_only
def test_share_shows_what_would_be_sent_then_opens_the_pull_request(library):  # noqa: F811
    page = open_shared_program(library)
    page.js(SHARE_STUB)
    page.js("SharedLibrary.ask()")
    page.b.wait_for(f"{SHARE}.hidden === false")
    page.b.click('#catbody [data-share="program"]')
    page.b.wait_for(f"!!{BOX} && !!{BOX}.querySelector('[data-sharedo=\"send\"]')")
    assert page.js(f"Array.from({BOX}.querySelectorAll('h5'), h => [h.textContent, Array.from(h.nextElementSibling.children, li => li.textContent)])") == [
        ["Files", ["files/main.py 120 bytes", "files/test_main.py 90 bytes"]], ["Left on this computer", ["data.json", "picture.png"]]]
    assert "Nothing is added to the shared library until the pull request is reviewed and merged." in page.js(f"{BOX}.textContent")
    assert page.js(f"(() => {{ const b = {BOX}.getBoundingClientRect(), p = document.querySelector('#catbody .agpane').getBoundingClientRect(); return b.left >= p.left - 1 && b.right <= p.right + 1; }})()")
    assert page.js("document.documentElement.scrollWidth <= window.innerWidth"), "no sideways scroll at 1280x700"
    where = shots_dir()
    if where:
        page.b.shot(where / "shared-library-share-box-1280x700.png")
    assert page.js("window.__posts") == [[f"/api/shared-library/share/check?dept={DEPT}", "POST", {"kind": "program", "run": PROGRAM_RUN, "type": page.js(f"{SHARE}.dataset.sharetype")}]]
    page.b.click('#catbody [data-sharebox] [data-sharedo="send"]')
    page.b.wait_for(f"!!{BOX}.querySelector('a')")
    link = page.js(f"(() => {{ const a = {BOX}.querySelector('a'); return [a.getAttribute('href'), a.target, a.rel]; }})()")
    assert link == ["https://github.com/made-up/library/pull/7", "_blank", "noopener noreferrer"]
    sent = page.js("window.__posts[1]")
    assert sent[0] == f"/api/shared-library/share?dept={DEPT}" and sent[2]["digest"] == "d" * 64 and sent[2]["kind"] == "program" and "path" not in sent[2]
    assert page.js(f"{BOX}.querySelector('[data-sharedo=\"send\"]')") is None, "it cannot be sent twice"
    page.b.click('#catbody [data-sharebox] [data-sharedo="cancel"]')
    page.b.wait_for(f"!{BOX}")
    assert page.js("document.activeElement.dataset.share") == "program", "the focus is back on the button"


@browser_only
def test_a_share_the_cleaning_check_refuses_shows_the_findings_and_offers_no_pull_request(library):  # noqa: F811
    page = open_shared_program(library)
    page.js(SHARE_STUB)
    page.js(f"window.__check = {json.dumps(REFUSED)}")
    page.js("SharedLibrary.ask()")
    page.b.wait_for(f"{SHARE}.hidden === false")
    page.b.click('#catbody [data-share="program"]')
    page.b.wait_for(f"!!{BOX} && !!{BOX}.querySelector('[data-sharedo=\"cancel\"]')")
    found = page.js(f"Array.from({BOX}.querySelectorAll('h5'), h => [h.textContent, Array.from(h.nextElementSibling.children, li => li.textContent)]).pop()")
    assert found == ["The cleaning check found", ["files/main.py, line 3: an email address"]]
    assert page.js(f"{BOX}.querySelector('[data-sharedo=\"send\"]')") is None and page.js(f"{BOX}.querySelector('[data-sharedo=\"cancel\"]').textContent") == "Close"
    where = shots_dir()
    if where:
        page.b.shot(where / "shared-library-share-refused-1280x700.png")
    assert len(page.js("window.__posts")) == 1, "nothing was sent"
