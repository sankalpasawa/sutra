"""The library page after the template library audit of 1 Dec 2026 (D475): the real page in Chrome, against the fake backend.

Runs only with SUTRA_BROWSER=1 (the gate skips the browser tests). The fake backend serves the real pages and the real style sheets; its captured catalog
holds one artifact and 27 sections, too few to overflow a pane, so each test gets a made-up catalog instead: 84 sections under 12 types, 40 artifacts (one of
them a folder of 27 files) and 40 workflow outputs. Every name, business and run id in it is invented.

  bugs 1 and 14   the list and the detail of all three shelves (Artifacts, Artifact templates, Workflow outputs) scroll inside the pane, the last row can be
                  reached with the mouse wheel, and a 27-file list scrolls: at 1280x700 and at 1920x1080
  bug 2           after 60 presses of Tab the shelf tabs and the search box are still in view
  bug 3           the left rail fits a window 700px and 600px tall, on the library page and on a team page: every entry is on screen, the page does not
                  scroll, the rail does not scroll, and a label still opens to its right
  bug 4           with run templates off for the team the two Use buttons are disabled and the note names the switch in Settings; no developer wording
  bug 5           the two tab lists answer the arrow keys, Home and End; the open tab is the one Tab reaches; each tab names its panel
  bug 6           an Artifacts shelf with no finished work says so and links to the team's page; a search that matches nothing says that instead
  bug 10          the library page asks for no run's timing when it loads; a team's page still does
  bug 12          a column header of the Used by table is on one line, never cut inside a word, and the table stays inside the pane
  bug 15          each file of a folder artifact opens in the detail pane by its kind (code, text, JSON tree, table, a frame with no script); a long text
                  shows its first part and Show all; All files goes back; a program's row says "Program, N files"
  scripts         a program's files are drawn in groups: Scripts first (the entry and the test the run recorded, then other code), Documents, Data and
                  settings, Other files; every one opens in the viewer
  outputs shelf   the Workflow outputs shelf lists the kept outputs; with none it says why nothing is shown, and a search with no match says that instead
  bug 16          an artifact's badge says how its run ended; only a practice run says "mock", and nothing that did not finish says "live"
  bug 17          "Start from this" is in the header of an artifact whose run finished and of no other; it asks what should change, and says so in the
                  box when the run cannot be continued
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import pytest

browser_only = pytest.mark.browser

FIXTURES = Path(__file__).resolve().parent / "fixtures"
DEPT = "web"
SIZES = ((1280, 700), (1920, 1080))
SHELVES = ("templates", "artifacts", "outputs")
FILES = 27
OUTCOMES = ("done", "done_with_open_items", "stopped", "crashed", "not recorded")
PROGRAM_RUN = "j2-19990101-040000"
PROGRAM_FILES = (("main.py", 120), ("test_main.py", 90), ("notes.md", 400), ("data.json", 80), ("table.csv", 60), ("page.html", 200), ("picture.png", 900),
                 ("big.txt", 430000), ("tool.bin", 64), ("start_here.py", 150), ("checks.py", 110), ("settings.yaml", 40))
# What the made-up run recorded: its entry is start_here.py and its test is checks.py. main.py and test_main.py are in no receipt.
PROGRAM_FACTS = {"entry": ["start_here.py"], "entry_from": "real run", "command": ["python3", "start_here.py"], "folder": "/made/up/folder", "given": ["MADE_UP_KEY_FILE"],
                 "real_run": {"id": "rr-W-5-1", "workflow": "W-5", "ran": True, "exit": 0, "status": "partial", "time": "1999-01-01T05:00:00"}, "real_runs": 1,
                 "tests": [{"file": "checks.py", "pass": True, "time": "1999-01-01T04:30:00", "evidence": "python3 checks.py exited 0 in the sandbox (OK)"}], "test_runner": None}


def made_up_catalog(captured: dict) -> dict:
    """The captured catalog's shape with invented rows: enough of them to overflow every pane at 1080px of height."""
    catalog = json.loads(json.dumps(captured))
    types = []
    for t in range(12):
        kind = f"madeup{t:02d}"
        sections = []
        for s in range(7):
            name = f"part-{s}"
            sections.append({"section": name, "whole": False,
                             "generic": {"key": f"{kind}/{name}/generic/v1", "name": f"Made-up/{t} · Part {s}", "version": 1, "fields": 2, "outputs": 0, "highlight": None},
                             "variants": [{"key": f"{kind}/{name}/example-shop-{v}/v1", "name": f"Example shop {v} part {s}", "version": 1, "mock": True,
                                           "made_by_run": f"j2-19990101-0000{v:02d}", "fields": 3, "outputs": 0, "highlight": None} for v in range(2)]})
        types.append({"type": kind, "label": f"Made-up type {t}", "tag": "Doc", "is_type": True, "sections": sections})
    catalog["shelf"]["types"] = types
    row = catalog["artifacts"][0]
    artifacts = []
    for a in range(40):
        item = json.loads(json.dumps(row))
        run = f"j2-19990101-01{a:04d}"
        item.update({"id": f"{run}/website", "run": run, "label": f"Made-up artifact {a}", "business": f"Example shop {a}", "business_type": "example", "date": "1999-01-01 00:00:00",
                     "mock": True, "status": "not recorded", "highlight": False, "sections": [], "data_file": None, "listing": None, "files": []})
        artifacts.append(item)
    for n, status in enumerate(OUTCOMES, start=1):          # five runs that were not practice runs, one per way a run can end
        artifacts[n].update({"mock": False, "status": status, "label": f"Made-up artifact that ended {status}"})
    listing = [{"path": f"folder/made-up-file-{n:02d}.txt", "bytes": 100 + n} for n in range(FILES)]
    artifacts[0].update({"label": "Made-up folder of files", "file": "folder", "preview": "files", "listing": {"folder": "folder", "files": listing}, "files": listing})
    program = [{"path": name, "bytes": size} for name, size in PROGRAM_FILES]
    artifacts[6].update({"id": f"{PROGRAM_RUN}/made-up-program", "run": PROGRAM_RUN, "type": "made_up_program", "label": "Made-up program", "tag": "Program", "form": "agent",
                         "file": "made-up-program/", "preview": "folder", "mock": False, "status": "done", "listing": {"folder": "made-up-program", "files": program},
                         "files": [name for name, _ in PROGRAM_FILES], "is_program": True})
    catalog["artifacts"] = artifacts
    catalog["library_artifacts"] = [
        {"slug": f"made-up-output-{o}", "name": f"Made-up output {o}", "product": "example", "file": f"out-{o}.md", "text": "\n".join(f"Line {n} of a made-up output." for n in range(120)),
         "versions": [{"version": 1}], "latest": {"version": 1, "team": "Example team", "run": f"j2-19990101-02{o:04d}", "workflow": "W-1", "workflow_name": "Made-up workflow",
                                                 "stage": "build", "zone": "example", "mock": True}}
        for o in range(40)]
    return catalog


class LibraryPage:
    def __init__(self, browser: Any, server: Any) -> None:
        self.b, self.server = browser, server

    def open(self, shelf: str, width: int, height: int, query: str = "") -> "LibraryPage":
        self.b.set_size(width, height)
        self.b.goto(f"{self.server.url}/d/{DEPT}/library?view={shelf}{query}")
        self.b.wait_for("window.DeptExt !== undefined && DeptExt.state().started === true")
        self.b.wait_for("CAT.loaded === true && !!document.querySelector('#catbody .agwrap')")
        return self

    def js(self, expression: str) -> Any:
        return self.b.js(expression)

    def box(self, selector: str) -> dict:
        """What a scrolling box is on screen: its place, how much it holds, and whether its own style lets it scroll."""
        return self.js(f"""(() => {{ const e = document.querySelector({json.dumps(selector)}), r = e.getBoundingClientRect(), s = getComputedStyle(e);
            return {{top: r.top, bottom: r.bottom, height: r.height, client: e.clientHeight, scroll: e.scrollHeight, overflowY: s.overflowY}}; }})()""")

    def wheel(self, selector: str, dy: int) -> None:
        """The mouse wheel over the middle of a box, as Chrome delivers it (not a script's scrollTop)."""
        x, y = self.js(f"(() => {{ const r = document.querySelector({json.dumps(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }})()")
        self.b._send("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": x, "y": y, "deltaX": 0, "deltaY": dy})

    def wheel_to_end(self, selector: str) -> int:
        for _ in range(60):
            before = self.js(f"document.querySelector({json.dumps(selector)}).scrollTop")
            self.wheel(selector, 1200)
            self.b.wait_for(f"(() => {{ const e = document.querySelector({json.dumps(selector)}); return e.scrollTop !== {before} || e.scrollTop + e.clientHeight >= e.scrollHeight - 1; }})()", timeout=3.0)
            if self.js(f"(() => {{ const e = document.querySelector({json.dumps(selector)}); return e.scrollTop + e.clientHeight >= e.scrollHeight - 1; }})()"):
                break
        return self.js(f"document.querySelector({json.dumps(selector)}).scrollTop")

    def visible_in(self, child: str, box: str) -> bool:
        """The LAST element matching `child` lies wholly inside `box` and inside the window."""
        return bool(self.js(f"""(() => {{ const all = document.querySelectorAll({json.dumps(child)}), e = all[all.length - 1]; if (!e) return false;
            const r = e.getBoundingClientRect(), b = document.querySelector({json.dumps(box)}).getBoundingClientRect();
            return r.height > 0 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && r.bottom <= innerHeight + 1; }})()"""))


def library_with(make_fake_server, tmp_path, browser, change) -> LibraryPage:
    root = tmp_path / "fixtures"
    shutil.copytree(FIXTURES, root)
    captured = root / "j2" / "catalog.json"
    captured.write_text(json.dumps(change(json.loads(captured.read_text(encoding="utf-8")))), encoding="utf-8")
    server = make_fake_server(fixtures_dir=root)
    server.client.reset()
    server.client.stage("2")          # the Web team exists
    return LibraryPage(browser, server)


@pytest.fixture()
def library(make_fake_server, tmp_path, browser) -> LibraryPage:
    return library_with(make_fake_server, tmp_path, browser, made_up_catalog)


@pytest.fixture()
def empty_library(make_fake_server, tmp_path, browser) -> LibraryPage:
    """A team with no finished run, in an app that has kept no workflow output yet: the catalog lists no artifact and no output."""
    return library_with(make_fake_server, tmp_path, browser, lambda catalog: {**catalog, "artifacts": [], "library_artifacts": []})


def shots_dir() -> Path | None:
    import os
    where = os.environ.get("SUTRA_LIBRARY_SHOTS")
    if not where:
        return None
    Path(where).mkdir(parents=True, exist_ok=True)
    return Path(where)


# ---------------------------------------------------------------------------------------------------------------------
# bugs 1 and 14: the panes scroll
# ---------------------------------------------------------------------------------------------------------------------
CSS = Path(__file__).resolve().parents[2] / "sutra_app" / "ui" / "static" / "css"


def test_the_scroll_rule_is_in_sutras_own_sheet_and_j2s_copy_is_not_edited():
    """No browser needed: the rule that gives `#catbody` the pane's height is Sutra's (sutra-panel.css, loaded after j2.css); j2.css is a byte copy of J2's sheet (D136)."""
    panel = (CSS / "sutra-panel.css").read_text(encoding="utf-8")
    assert panel.count("#pane-catalog > #catbody{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}") == 1
    assert "#catbody" not in (CSS / "j2.css").read_text(encoding="utf-8")


@browser_only
@pytest.mark.parametrize("width, height", SIZES)
@pytest.mark.parametrize("shelf", SHELVES)
def test_the_list_and_the_detail_of_every_shelf_scroll_inside_the_pane(library, shelf, width, height):
    page = library.open(shelf, width, height)
    pane, lst = page.box("#pane-catalog"), page.box("#catbody .aglist")
    assert page.js("document.querySelectorAll('#catbody .aglist .agrow').length") >= 40
    assert pane["scroll"] <= pane["client"] + 1, f"the pane itself overflows by {pane['scroll'] - pane['client']}px: its columns are taller than it is"
    assert lst["overflowY"] == "auto" and lst["scroll"] > lst["client"] > 100, lst
    assert lst["bottom"] <= pane["bottom"] + 1 and lst["bottom"] <= height + 1, "the list ends inside the pane and inside the window"
    assert page.visible_in("#catbody .aglist .agrow", "#catbody .aglist") is False, "the last row starts out of sight"
    assert page.wheel_to_end("#catbody .aglist") > 0, "the mouse wheel moves the list"
    assert page.visible_in("#catbody .aglist .agrow", "#catbody .aglist") is True, "and reaches its last row"
    assert page.js("document.getElementById('pane-catalog').scrollTop") == 0, "the wheel moved the list, not the clipped pane"
    where = shots_dir()
    if where:
        page.b.shot(where / f"library-{shelf}-list-at-its-end-{width}x{height}.png")
    assert page.b.console_errors == []


@browser_only
@pytest.mark.parametrize("width, height", SIZES)
def test_a_workflow_outputs_text_is_read_to_its_last_line_inside_the_detail(library, width, height):
    """The Workflow outputs shelf (D472) shows a version's text in a box of its own (J2's 340px `pre`, which scrolls): the detail holds it inside the pane and the
    window, and the wheel reads it to its last line without moving the clipped pane."""
    page = library.open("outputs", width, height)
    page.b.wait_for("!!document.querySelector('#catbody .agpane [data-outtext]')")
    detail, pane, text = page.box("#catbody .agpane"), page.box("#pane-catalog"), page.box("#catbody [data-outtext]")
    assert detail["overflowY"] == "auto" and detail["client"] > 100, detail
    assert detail["bottom"] <= pane["bottom"] + 1 and detail["bottom"] <= height + 1, "the detail ends inside the pane and inside the window"
    assert text["scroll"] > text["client"], text
    assert page.wheel_to_end("#catbody [data-outtext]") > 0
    assert page.js("(() => { const e = document.querySelector('#catbody [data-outtext]'); return e.scrollTop + e.clientHeight >= e.scrollHeight - 1; })()") is True
    if detail["scroll"] > detail["client"]:          # a short window: the detail scrolls too, down to the end of the text box
        page.js("document.querySelector('#catbody .agpane').scrollTop = 1e6")
    assert page.visible_in("#catbody [data-outtext]", "#catbody .agpane") is True, "the end of the text box is in view"
    assert page.js("document.getElementById('pane-catalog').scrollTop") == 0


@browser_only
@pytest.mark.parametrize("width, height", SIZES)
def test_an_artifacts_list_of_27_files_scrolls_to_its_last_file(library, width, height):
    """Bug 14: a folder artifact lists its files in the Human-readable tab; the 27th can be reached."""
    page = library.open("artifacts", width, height)
    page.b.click('#catbody [data-shelftab="human"]')
    page.b.wait_for("document.querySelectorAll('#catbody [data-shelffilepath]').length > 0")
    assert page.js("document.querySelectorAll('#catbody [data-shelffilepath]').length") == FILES
    detail = page.box("#catbody .agpane")
    if detail["scroll"] > detail["client"]:          # a tall window may show all 27 at once; then there is nothing to scroll
        assert page.visible_in("#catbody [data-shelffilepath]", "#catbody .agpane") is False
        assert page.wheel_to_end("#catbody .agpane") > 0
    else:
        assert height > 700, "at 700px of height 27 files do not fit: the detail must scroll"
    assert page.visible_in("#catbody [data-shelffilepath]", "#catbody .agpane") is True, "the last file is in view"
    assert detail["bottom"] <= height + 1
    where = shots_dir()
    if where:
        page.b.shot(where / f"artifact-27-files-last-file-{width}x{height}.png")


# ---------------------------------------------------------------------------------------------------------------------
# bug 2: Tab never scrolls the shelf tabs and the search box away
# ---------------------------------------------------------------------------------------------------------------------
@browser_only
@pytest.mark.parametrize("width, height", SIZES)
def test_after_sixty_tabs_the_shelf_tabs_and_the_search_box_are_still_in_view(library, width, height):
    page = library.open("templates", width, height)
    page.b.click("#catq")
    for _ in range(60):
        page.b.press("Tab")
    assert page.js("document.getElementById('pane-catalog').scrollTop") == 0, "focus scrolled the clipped pane"
    for selector in ('.libviews [data-catview="artifacts"]', '.libviews [data-catview="templates"]', '.libviews [data-catview="outputs"]', "#catq"):
        on_screen = page.js(f"(() => {{ const r = document.querySelector({json.dumps(selector)}).getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; }})()")
        assert on_screen is True, f"{selector} is no longer in view after 60 Tabs"
    focused = page.js("(() => { const e = document.activeElement, r = e.getBoundingClientRect(); return {tag: e.tagName, top: r.top, bottom: r.bottom}; })()")
    assert 0 <= focused["top"] and focused["bottom"] <= height + 1, f"the focused control is on screen: {focused}"
    where = shots_dir()
    if where:
        page.b.shot(where / f"library-after-60-tabs-{width}x{height}.png")


# ---------------------------------------------------------------------------------------------------------------------
# bug 16: the badge follows the run's outcome
# ---------------------------------------------------------------------------------------------------------------------
@browser_only
def test_an_artifacts_badge_says_how_its_run_ended(library):
    page = library.open("artifacts", 1280, 700)
    rows = page.js("""Array.from(document.querySelectorAll('#catbody .aglist .agrow'), r => [r.querySelector('.agt b').textContent, r.querySelector('.libbadge').textContent,
        r.querySelector('.libbadge').className])""")
    said = {label: (words, cls) for label, words, cls in rows}
    assert said["Made-up folder of files"] == ("mock", "libbadge mock")                    # a practice run keeps its word
    assert said["Made-up artifact that ended done"] == ("done", "libbadge live")           # the one green badge
    for status in OUTCOMES[1:]:
        assert said[f"Made-up artifact that ended {status}"] == (status.replace("_", " "), "libbadge"), status
    assert not any(words == "live" for _, words, _ in rows), "no artifact is called live"
    page.b.expect_failed("/api/artifact", 404)                                             # the made-up run has no file to preview: the fake backend says so
    page.b.click('#catbody .aglist .agrow:nth-child(4)')                                   # the stopped one: its header and its Summary say so too
    page.b.wait_for("document.querySelector('#catbody .agpane h2').textContent.includes('ended stopped')")
    assert page.js("document.querySelector('#catbody .agpane .aby .libbadge').textContent") == "stopped"
    page.b.wait_for("!!document.querySelector('#catbody [data-shelfsum=\"artifact\"]')")
    summary = page.js("document.querySelector('#catbody [data-shelfsum=\"artifact\"]').innerText")
    assert "Run ended" in summary and "Live or mock" not in summary
    where = shots_dir()
    if where:
        page.b.shot(where / "artifact-badges-by-outcome-1280x700.png")


# ---------------------------------------------------------------------------------------------------------------------
# bug 17: "Start from this" on a finished artifact
# ---------------------------------------------------------------------------------------------------------------------
def pick(page: LibraryPage, label: str) -> None:
    page.b.expect_failed("/api/artifact", 404)          # the made-up runs have no file to preview
    page.js(f"Array.from(document.querySelectorAll('#catbody .aglist .agrow')).find(r => r.querySelector('.agt b').textContent === {json.dumps(label)}).click()")
    page.b.wait_for(f"document.querySelector('#catbody .agpane h2').textContent.includes({json.dumps(label)})")


@browser_only
def test_start_from_this_is_offered_only_for_an_artifact_whose_run_finished(library):
    page = library.open("artifacts", 1280, 700)
    page.b.wait_for("window.LibraryExt !== undefined && LibraryExt.state().started === true && window.StartFrom !== undefined")
    offered = {}
    for status in OUTCOMES:
        pick(page, f"Made-up artifact that ended {status}")
        offered[status] = page.js("document.querySelectorAll('#catbody .agpane [data-act=\"start-from\"]').length")
    assert offered == {"done": 1, "done_with_open_items": 1, "stopped": 0, "crashed": 0, "not recorded": 0}
    pick(page, "Made-up folder of files")                # a practice run that recorded no outcome
    assert page.js("document.querySelectorAll('#catbody .agpane [data-act=\"start-from\"]').length") == 0


@browser_only
def test_start_from_this_asks_what_should_change_and_says_why_when_the_run_cannot_be_continued(library):
    page = library.open("artifacts", 1280, 700)
    page.b.wait_for("window.LibraryExt !== undefined && LibraryExt.state().started === true && window.StartFrom !== undefined")
    pick(page, "Made-up artifact that ended done")
    page.b.click('#catbody .agpane [data-act="start-from"]')
    page.b.wait_for("!!document.querySelector('#catbody [data-startfrom-box] textarea')")
    assert page.js("document.querySelector('#catbody [data-startfrom-box] label span').textContent") == "What should change?"
    assert page.js("document.activeElement.tagName") == "TEXTAREA"
    looks = page.js("""Array.from(document.querySelectorAll('#catbody [data-startfrom-box] button'), b => { const s = getComputedStyle(b);
        return [b.textContent, b.className, s.borderTopLeftRadius, s.backgroundColor]; })""")
    assert [(x[0], x[1]) for x in looks] == [("Start", "ghost"), ("Cancel", "ghost")], "both are the page's own buttons, not the browser's"
    assert looks[0][2:] == looks[1][2:] and looks[0][2] != "0px", looks
    page.b.click('#catbody [data-startfrom-box] [data-sf="start"]')                     # no words yet: nothing is sent
    page.b.wait_for("!document.querySelector('#catbody [data-startfrom-box] [data-sf=\"note\"]').hidden")
    assert page.js("document.querySelector('#catbody [data-startfrom-box] [data-sf=\"note\"]').textContent") == "Say what should change first."
    assert [r for r in page.server.client.log("/api/") if r["method"] == "POST"] == []
    where = shots_dir()
    if where:
        page.b.shot(where / "start-from-this-box-on-a-finished-artifact-1280x700.png")
    page.b.expect_failed("/api/runs/", 404)                                              # the made-up run is not one the app started: it says so, and posts nothing
    page.b.type("#catbody [data-startfrom-box] textarea", "Make the heading shorter")
    page.b.click('#catbody [data-startfrom-box] [data-sf="start"]')
    page.b.wait_for("document.querySelector('#catbody [data-startfrom-box] [data-sf=\"note\"]').textContent.startsWith('This run cannot be continued')")
    assert page.js("document.querySelector('#catbody [data-startfrom-box] [data-sf=\"start\"]').disabled") is False
    assert [r["path"] for r in page.server.client.log("/api/runs/")] == ["/api/runs/j2-19990101-010001"]
    assert [r for r in page.server.client.log("/api/") if r["method"] == "POST"] == [], "nothing was posted"
    page.b.click('#catbody [data-startfrom-box] [data-sf="cancel"]')
    assert page.js("document.querySelectorAll('#catbody [data-startfrom-box]').length") == 0


# ---------------------------------------------------------------------------------------------------------------------
# bug 3: the rail fits a short window
# ---------------------------------------------------------------------------------------------------------------------
def test_the_rails_three_steps_are_in_sutras_sheet_and_none_makes_it_scroll():
    """No browser needed: the steps are Sutra's (j2.css is not edited) and the rail gets no overflow of its own, which would clip its labels."""
    panel = (CSS / "sutra-panel.css").read_text(encoding="utf-8")
    for step, entry in (("990", "46"), ("780", "38"), ("630", "32")):
        assert panel.count(f"@media (max-height:{step}px){{") == 1 and f"#rail .ri{{height:{entry}px}}" in panel, step
    assert "max-height" not in (CSS / "j2.css").read_text(encoding="utf-8").split("#rail.rail.tabs{", 1)[1].split("}", 1)[0]
    import re
    assert not re.search(r"#rail(\.rail\.tabs)?\{[^}]*overflow", panel), "the rail never scrolls"


RAIL = """(() => { const r = document.getElementById('rail'), box = r.getBoundingClientRect();
    const entries = Array.from(r.querySelectorAll('.ri, .rtheme')).filter(e => e.offsetParent !== null).map(e => { const b = e.getBoundingClientRect();
        return {name: e.getAttribute('aria-label') || e.id || e.className, top: b.top, bottom: b.bottom, height: b.height}; });
    return {rail: {client: r.clientHeight, scroll: r.scrollHeight, bottom: box.bottom, overflowY: getComputedStyle(r).overflowY}, entries,
            page: document.documentElement.scrollHeight, inner: innerHeight}; })()"""


def rail_of(page: LibraryPage, where: str, width: int, height: int) -> dict:
    page.b.set_size(width, height)
    page.b.goto(f"{page.server.url}/d/{DEPT}/" + ("library" if where == "library" else "?view=detail"))
    page.b.wait_for("window.DeptExt !== undefined && DeptExt.state().started === true")
    page.b.wait_for("document.querySelectorAll('#rail .ri').length > 10")
    return page.js(RAIL)


@browser_only
@pytest.mark.parametrize("where", ("library", "team"))
@pytest.mark.parametrize("width, height", ((1280, 700), (1280, 600), (1920, 1080)))
def test_the_rail_fits_the_window_and_never_scrolls(library, where, width, height):
    got = rail_of(library, where, width, height)
    rail, entries = got["rail"], got["entries"]
    assert len(entries) >= 12, [e["name"] for e in entries]
    assert rail["scroll"] <= rail["client"] + 1, f"the rail needs {rail['scroll']}px and has {rail['client']}px"
    assert rail["overflowY"] == "visible", "the rail does not scroll: its labels open to the right of it"
    assert got["page"] <= got["inner"] + 1, f"the page scrolls: {got['page']}px in a window of {got['inner']}px"
    below = [e["name"] for e in entries if e["bottom"] > height + 0.5 or e["top"] < -0.5]
    assert below == [], f"entries off screen at {width}x{height}: {below}"
    assert min(e["height"] for e in entries) >= 26, "every entry keeps a size a mouse can hit"
    if height >= 1000:
        assert max(e["height"] for e in entries) == 58, "a tall window keeps J2's own size"
    where_to = shots_dir()
    if where_to:
        library.b.shot(where_to / f"rail-{where}-{width}x{height}.png")


@browser_only
def test_a_rail_entrys_label_still_opens_to_its_right_in_a_short_window(library):
    rail_of(library, "library", 1280, 700)
    library.b.hover('#rail .ri.s-set')
    library.b.wait_for("getComputedStyle(document.querySelector('#rail .ri.s-set .rlbl')).opacity === '1'")
    label = library.js("(() => { const b = document.querySelector('#rail .ri.s-set .rlbl').getBoundingClientRect(), r = document.getElementById('rail').getBoundingClientRect(); return {left: b.left, right: b.right, top: b.top, bottom: b.bottom, rail: r.right}; })()")
    assert label["left"] >= label["rail"] - 14 and label["right"] > label["rail"] + 20, f"the label is drawn outside the rail, not clipped by it: {label}"
    assert 0 <= label["top"] and label["bottom"] <= 700


# ---------------------------------------------------------------------------------------------------------------------
# bug 4: the Use buttons while run templates are off
# ---------------------------------------------------------------------------------------------------------------------
RT_PANE = """(() => { const row = {id: "made-up-template", key: "rt/made-up-template", name: "Made-up template"};
    const base = {id: row.id, name: row.name, stages: ["build"], facts_slots: [], used_by: [],
                  workflows: [{key: "W-1", name: "Made-up step", stage: "build", section: "Part", depends_on: []}, {key: "W-2", name: "Another made-up step", stage: "build", section: "Part", depends_on: []}]};
    const draw = (enabled, picked) => { RTP.data[row.id] = Object.assign({}, base, enabled === undefined ? {} : {enabled}); RTP.picked[row.id] = picked;
        const host = document.createElement("div"); host.innerHTML = rtPane(row, null);
        const all = host.querySelector('[data-rtuse="all"]'), sel = host.querySelector('[data-rtuse="sel"]');
        return {all: {disabled: all.getAttribute("aria-disabled"), href: all.getAttribute("href")}, sel: {disabled: sel.getAttribute("aria-disabled"), href: sel.getAttribute("href")},
                note: host.querySelector("[data-rtnote]").textContent}; };
    return {off: draw(false, ["W-1"]), offNone: draw(false, []), on: draw(true, ["W-1"]), onNone: draw(true, []), unknown: draw(undefined, ["W-1"])}; })()"""


@browser_only
def test_the_use_buttons_are_disabled_with_a_plain_reason_while_run_templates_are_off(library):
    """The page's own rtPane, drawn in Chrome from a made-up run template: off for the team, on, and an answer that does not say (an older server)."""
    page = library.open("templates", 1280, 700)
    got = page.js(RT_PANE)
    reason = "Run templates are off for this team. Turn on \u201cStart from a run template\u201d in Settings to use one."
    for case in ("off", "offNone"):
        assert got[case]["all"] == {"disabled": "true", "href": None} and got[case]["sel"] == {"disabled": "true", "href": None}, case
        assert got[case]["note"] == reason, case
    assert got["on"]["all"]["disabled"] is None and "template=made-up-template&workflows=all" in got["on"]["all"]["href"]
    assert got["on"]["sel"]["disabled"] is None and "workflows=W-1" in got["on"]["sel"]["href"] and got["on"]["note"].startswith("1 workflow of 2 selected")
    assert got["onNone"]["sel"] == {"disabled": "true", "href": None} and got["onNone"]["note"].startswith("Use the whole template, or tick only")      # as before: nothing ticked
    assert got["unknown"] == got["on"], "an answer without `enabled` keeps the buttons: only a team that has them off loses them"
    shown = page.js("document.documentElement.innerHTML")
    assert "J2_RUN_TEMPLATES" not in shown, "no developer's setting name is on the page"


# ---------------------------------------------------------------------------------------------------------------------
# bug 6: the Artifacts shelf with nothing on it
# ---------------------------------------------------------------------------------------------------------------------
@browser_only
def test_an_empty_artifacts_shelf_says_why_and_what_to_do_next(empty_library):
    page = empty_library.open("artifacts", 1280, 700)
    pane = page.js("document.querySelector('#catbody .agpane').innerText.trim()")
    assert pane == "No finished work yet. When a project finishes, what it made is kept on this shelf. Start one on the team\u2019s page."
    assert page.js("document.querySelector('#catbody .agpane [data-shelfempty] a').getAttribute('href')") == f"/d/{DEPT}/"
    assert page.js("document.querySelector('#catbody .aglist').innerText.trim()") == "No finished work yet."
    assert "Nothing to show" not in page.js("document.getElementById('pane-catalog').innerText")
    where = shots_dir()
    if where:
        page.b.shot(where / "artifacts-shelf-empty-1280x700.png")


@browser_only
def test_a_search_that_matches_no_artifact_says_that_and_not_that_there_is_no_work(library):
    page = library.open("artifacts", 1280, 700)
    page.b.type("#catq", "zzzz no such thing")
    page.b.wait_for("document.querySelectorAll('#catbody .aglist .agrow').length === 0")
    assert page.js("document.querySelector('#catbody .agpane').innerText.trim()") == "Nothing matches your search or filter."
    assert page.js("document.querySelector('#catbody .aglist').innerText.trim()").startswith("Nothing matches.")


# ---------------------------------------------------------------------------------------------------------------------
# bug 10: no request for a run's timing on the library page
# ---------------------------------------------------------------------------------------------------------------------
@browser_only
def test_the_library_page_asks_for_no_runs_timing_and_a_teams_page_still_does(library):
    page = library.open("templates", 1280, 700)
    page.b.wait_for("CAT.loaded === true")
    assert [r["path"] for r in page.server.client.log("/api/timing")] == [], "the library page shows no run: it asks for no timing"
    assert page.b.console_errors == [] and page.b.failed_requests == []
    page.b.goto(f"{page.server.url}/d/{DEPT}/?view=detail")
    page.b.wait_for("window.DeptExt !== undefined && DeptExt.state().started === true")
    page.b.wait_for("typeof loadTiming === 'function'")
    deadline_js = "new Promise(r => setTimeout(r, 400)).then(() => true)"
    page.js(deadline_js)
    assert len(page.server.client.log("/api/timing")) >= 1, "a team's page asks as before"


# ---------------------------------------------------------------------------------------------------------------------
# bug 12: a column header is not cut inside a word
# ---------------------------------------------------------------------------------------------------------------------
USED_BY = """(() => { const scopes = ["documents", "website", "design", "report", "notes"].map(k => ({key: k, label: "Made-up " + k}));
    const runs = Array.from({length: 6}, (_, n) => ({run: "j2-19990101-03000" + n + "-a-long-made-up-run-id-that-needs-room", workflows: 3, of: 20, scopes,
        counts: Object.fromEntries(scopes.map(s => [s.key, {reused: 2, adapted: 1, created: 4}]))}));
    const pane = document.querySelector('#catbody .agpane'); pane.innerHTML = rtUsedBy({used_by: runs});
    const box = pane.getBoundingClientRect(), table = pane.querySelector('table').getBoundingClientRect();
    return {heads: Array.from(pane.querySelectorAll('thead th'), th => { const r = document.createRange(); r.selectNodeContents(th);
                const lines = new Set(Array.from(r.getClientRects(), c => Math.round(c.top))); return [th.textContent, lines.size, getComputedStyle(th).overflowWrap]; }),
            inside: table.right <= box.right + 1, paneOverflow: pane.scrollWidth - pane.clientWidth, cellWrap: getComputedStyle(pane.querySelector('tbody td')).overflowWrap}; })()"""


@browser_only
@pytest.mark.parametrize("width, height", ((1280, 700), (1440, 900), (1920, 1080)))
def test_a_column_header_of_the_used_by_table_is_never_cut_inside_a_word(library, width, height):
    """The page's own rtUsedBy, drawn in the detail pane from six made-up runs with five groups of types (seven columns)."""
    page = library.open("templates", width, height)
    got = page.js(USED_BY)
    heads = {text: (lines, wrap) for text, lines, wrap in got["heads"]}
    assert heads["Workflows"] == (1, "normal") and heads["Run"] == (1, "normal"), heads
    assert all(lines <= 2 and wrap == "normal" for lines, wrap in heads.values()), heads          # "Made-up documents" may take two lines: it breaks at its space
    assert got["cellWrap"] == "anywhere", "the cells keep J2's rule: a long run id still wraps instead of widening the page"
    assert got["inside"] is True and got["paneOverflow"] <= 1, got


# ---------------------------------------------------------------------------------------------------------------------
# bug 5: the tabs answer the arrow keys and name their panels
# ---------------------------------------------------------------------------------------------------------------------
SHELF_TABS = """Array.from(document.querySelectorAll('.libviews [role="tab"]'), t => ({view: t.dataset.catview, on: t.getAttribute('aria-selected'), tabindex: t.getAttribute('tabindex'),
    controls: t.getAttribute('aria-controls'), focus: t === document.activeElement}))"""


def key(page: LibraryPage, name: str) -> None:
    """A key press. The browser helper knows the arrows; Home and End are sent as Chrome's own key events."""
    codes = {"Home": 36, "End": 35}
    if name not in codes:
        page.b.press(name)
        return
    for kind in ("keyDown", "keyUp"):
        page.b._send("Input.dispatchKeyEvent", {"type": kind, "key": name, "code": name, "windowsVirtualKeyCode": codes[name], "nativeVirtualKeyCode": codes[name]})


def ready(page: LibraryPage) -> None:
    page.b.wait_for("window.LibraryExt !== undefined && LibraryExt.state().started === true")
    page.b.wait_for("document.querySelector('.libviews [role=\"tab\"]').hasAttribute('tabindex')")


@browser_only
def test_the_shelf_tabs_answer_the_arrow_keys_and_name_their_panel(library):
    page = library.open("templates", 1280, 700)
    ready(page)
    tabs = page.js(SHELF_TABS)
    assert [(t["view"], t["on"], t["tabindex"], t["controls"]) for t in tabs] == [("artifacts", "false", "-1", "catbody"), ("templates", "true", "0", "catbody"), ("outputs", "false", "-1", "catbody")]
    assert page.js("[document.getElementById('catbody').getAttribute('role'), document.getElementById('catbody').getAttribute('aria-label')]") == ["tabpanel", "Artifact templates"]
    page.js("document.querySelector('.libviews [data-catview=\"templates\"]').focus()")
    for name, view, label in (("ArrowRight", "outputs", "Workflow outputs"), ("ArrowRight", "artifacts", "Artifacts"), ("ArrowLeft", "outputs", "Workflow outputs"),
                             ("Home", "artifacts", "Artifacts"), ("End", "outputs", "Workflow outputs"), ("ArrowLeft", "templates", "Artifact templates")):
        if view == "artifacts":
            page.b.expect_failed("/api/artifact", 404)          # the made-up run of the first artifact has no file to preview
        key(page, name)
        page.b.wait_for(f"CAT.view === {json.dumps(view)} && document.activeElement === document.querySelector('.libviews [data-catview=\"{view}\"]')")
        now = {t["view"]: t for t in page.js(SHELF_TABS)}
        assert [v for v, t in now.items() if t["on"] == "true"] == [view] and [v for v, t in now.items() if t["tabindex"] == "0"] == [view], (name, now)
        assert page.js("document.getElementById('catbody').getAttribute('aria-label')") == label
        assert page.js(f"document.querySelector('#catbody .agwrap').dataset.shelf") == view
    page.b.press("ArrowDown")          # not one of the four keys: nothing moves
    assert page.js("CAT.view") == "templates"


@browser_only
def test_an_items_three_views_answer_the_arrow_keys_and_the_focus_stays_on_the_tab(library):
    page = library.open("artifacts", 1280, 700)
    ready(page)
    pick(page, "Made-up folder of files")
    page.b.wait_for("document.querySelectorAll('#catbody .atabs [role=\"tab\"]').length === 3 && document.querySelector('#catbody .atabs [role=\"tab\"]').hasAttribute('aria-controls')")
    state = """(() => { const tabs = Array.from(document.querySelectorAll('#catbody .atabs [role="tab"]')), panel = document.querySelector('#catbody .atabs').nextElementSibling;
        return {tabs: tabs.map(t => [t.dataset.shelftab, t.getAttribute('aria-selected'), t.getAttribute('tabindex'), t.getAttribute('aria-controls')]),
                focus: (document.activeElement.dataset || {}).shelftab || null, panel: [panel.id, panel.getAttribute('role'), panel.getAttribute('aria-label')]}; })()"""
    first = page.js(state)
    assert first["tabs"] == [["sum", "true", "0", first["panel"][0]], ["agent", "false", "-1", first["panel"][0]], ["human", "false", "-1", first["panel"][0]]]
    assert first["panel"][1:] == ["tabpanel", "Summary"] and first["panel"][0]
    page.js("document.querySelector('#catbody .atabs [data-shelftab=\"sum\"]').focus()")
    for name, tab, label in (("ArrowRight", "agent", "Agent-readable"), ("ArrowRight", "human", "Human-readable"), ("ArrowRight", "sum", "Summary"), ("End", "human", "Human-readable"), ("Home", "sum", "Summary")):
        key(page, name)
        page.b.wait_for(f"CAT.tab === {json.dumps(tab)} && (document.activeElement.dataset || {{}}).shelftab === {json.dumps(tab)}")
        now = page.js(state)
        assert [t[0] for t in now["tabs"] if t[1] == "true"] == [tab] and [t[0] for t in now["tabs"] if t[2] == "0"] == [tab], (name, now)
        assert now["panel"][1:] == ["tabpanel", label], (name, now)
    assert page.js("document.querySelectorAll('#catbody [data-shelfsum]').length") == 1, "Home is back on the Summary"


# ---------------------------------------------------------------------------------------------------------------------
# bug 15: a file of an artifact opens in the detail pane
# ---------------------------------------------------------------------------------------------------------------------
# The fake backend has no file for a made-up run, so the page's fetch of /api/artifact is answered here, in the page: made-up texts by file name, 404 for any other.
MADE_UP_FILES = """(() => { const big = Array.from({length: 40000}, (_, n) => "line " + n).join("\\n");
    window.__asked = [];
    const files = {"main.py": "import os\\nprint(os.name)\\n", "test_main.py": "assert True\\n", "data.json": '{"name": "made-up", "rows": [{"a": 1}, {"a": 2}]}',
                   "table.csv": "name,count\\nfirst,1\\nsecond,2\\n", "big.txt": big};
    const real = window.fetch;
    window.__program = [];
    window.fetch = (url, init) => { const m = /\\/api\\/artifact\\?name=([^&]+)/.exec(String(url));
        if (String(url).startsWith("/api/artifact/program?")) { window.__program.push(String(url));
            return Promise.resolve(new Response(JSON.stringify({program: __PROGRAM_FACTS__}), {status: 200, headers: {"Content-Type": "application/json"}})); }
        if (!m) return real(url, init);
        const name = decodeURIComponent(m[1]); window.__asked.push(String(url));
        const text = name.startsWith("made-up-program/") ? files[name.slice("made-up-program/".length)] : undefined;
        return Promise.resolve(new Response(text === undefined ? "" : text, {status: text === undefined ? 404 : 200})); };
    return Object.keys(files).length; })()""".replace("__PROGRAM_FACTS__", json.dumps(PROGRAM_FACTS))


def open_program(library) -> LibraryPage:
    page = library.open("artifacts", 1280, 700)
    page.b.wait_for("window.LibraryExt !== undefined && LibraryExt.state().started === true && window.ResultView !== undefined && window.RunResult !== undefined")
    assert page.js(MADE_UP_FILES) == 5
    pick(page, "Made-up program")
    page.b.click('#catbody [data-shelftab="human"]')
    page.b.wait_for(f"document.querySelectorAll('#catbody [data-shelffile]').length === {len(PROGRAM_FILES)}")
    return page


def open_file(page: LibraryPage, name: str) -> None:
    page.js(f"document.querySelector('#catbody [data-shelffile={json.dumps(name)}]').click()")
    page.b.wait_for(f"!!document.querySelector('#catbody [data-shelfviewer={json.dumps(name)}]') && !document.querySelector('#catbody [data-shelfviewer] .rvnote')?.textContent.startsWith('Opening')")


def back(page: LibraryPage) -> None:
    page.b.click("#catbody [data-shelfback]")
    page.b.wait_for("!document.querySelector('#catbody [data-shelfviewer]')")


@browser_only
def test_open_file_and_show_in_folder_post_the_files_name_and_run_and_show_a_refusal(library):
    """D477: the two buttons in the viewer's header. The server is the one that finds the file and decides; here its answers are made up in the page."""
    page = open_program(library)
    page.js("""(() => { const real = window.fetch; window.__acts = [];
        window.fetch = (url, init) => { const m = /^\\/api\\/artifact\\/(open|folder)\\?/.exec(String(url));
            if (!m) return real(url, init);
            window.__acts.push([String(url), (init || {}).method, JSON.parse((init || {}).body)]);
            const ok = m[1] === "folder";
            return Promise.resolve(new Response(JSON.stringify(ok ? {ok: true} : {ok: false, error: "This kind of file is not opened from here. Use Show in folder."}),
                {status: ok ? 200 : 409, headers: {"Content-Type": "application/json"}})); }; })()""")
    open_file(page, "main.py")
    buttons = page.js("Array.from(document.querySelectorAll('#catbody [data-shelfviewer] .rvhead [data-shelfact]'), b => [b.dataset.shelfact, b.textContent, b.className])")
    assert buttons == [["open", "Open file", "rvback"], ["folder", "Show in folder", "rvback"]], "the page's own button, no new look"
    assert page.js("document.querySelector('#catbody [data-shelfviewer] [data-shelfmsg]')") is None
    page.b.click('#catbody [data-shelfviewer] [data-shelfact="open"]')
    page.b.wait_for("!!document.querySelector('#catbody [data-shelfviewer] [data-shelfmsg]')")
    assert page.js("document.querySelector('#catbody [data-shelfviewer] [data-shelfmsg]').textContent") == "This kind of file is not opened from here. Use Show in folder."
    assert page.js("document.querySelectorAll('#catbody [data-shelfviewer] .rvcode code').length") == 2, "the file shown stays as it was"
    where = shots_dir()
    if where:
        page.b.shot(where / "artifact-file-open-refused-1280x700.png")
    page.b.click('#catbody [data-shelfviewer] [data-shelfact="folder"]')
    page.b.wait_for("!document.querySelector('#catbody [data-shelfviewer] [data-shelfmsg]')")
    acts = page.js("window.__acts")
    body = {"name": "made-up-program/main.py", "run": PROGRAM_RUN}
    assert acts == [[f"/api/artifact/open?x=1&dept={DEPT}", "POST", body], [f"/api/artifact/folder?x=1&dept={DEPT}", "POST", body]], "the name and the run, never a path"
    assert page.js("document.documentElement.scrollWidth <= window.innerWidth"), "the header wraps: no sideways scroll at 1280x700"


@browser_only
def test_a_programs_row_says_program_and_its_number_of_files(library):
    page = library.open("artifacts", 1280, 700)
    rows = dict(page.js("Array.from(document.querySelectorAll('#catbody .aglist .agrow'), r => [r.querySelector('.agt b').textContent, r.querySelector('.agt span').textContent])"))
    assert rows["Made-up program"].endswith(f"Program, {len(PROGRAM_FILES)} files") and "section" not in rows["Made-up program"]
    assert rows["Made-up artifact 9"].endswith("0 sections"), "an artifact that is not a program keeps its sections"


@browser_only
def test_each_file_of_an_artifact_opens_in_the_detail_pane_by_its_kind(library):
    page = open_program(library)
    open_file(page, "main.py")
    assert page.js("Array.from(document.querySelectorAll('#catbody [data-shelfviewer] .rvcode code'), c => c.textContent)") == ["import os", "print(os.name)"]
    assert page.js("getComputedStyle(document.querySelector('#catbody .rvcode')).fontFamily").lower().count("mono") >= 1, "code is in monospace"
    assert page.js("Array.from(document.querySelectorAll('#catbody [data-shelfhuman] > :not([data-shelfviewer])'), e => e.hidden)") == [True] * 4, "the groups make room for the file"
    head = page.js("(() => { const h = document.querySelector('#catbody [data-shelfviewer] .rvhead'); return [h.querySelector('.rvback').textContent, h.querySelector('b').textContent, h.querySelector('.rvdl').textContent, h.querySelector('.rvdl').getAttribute('href'), h.querySelector('.rvdl').getAttribute('download')]; })()")
    assert head[:3] == ["All files", "main.py", "Download"] and head[4] == "main.py"
    assert head[3] == f"/api/artifact?name=made-up-program%2Fmain.py&run={PROGRAM_RUN}&dept={DEPT}"
    assert page.js("window.__asked") == [f"/api/artifact?name=made-up-program%2Fmain.py&run={PROGRAM_RUN}"], "one request, for the file the server's list named"
    where = shots_dir()
    if where:
        page.b.shot(where / "artifact-file-code-in-the-detail-pane-1280x700.png")
    back(page)
    assert page.js("[document.querySelector('#catbody [data-shelfhuman] > [data-shelfgroup]').hidden, document.activeElement.dataset.shelffile]") == [False, "main.py"], "Back shows the list, the focus on the file"

    open_file(page, "data.json")
    assert page.js("document.querySelectorAll('#catbody [data-shelfviewer] .rvjson details.rvj').length") >= 3
    assert page.js("document.querySelector('#catbody .rvjson summary').textContent") == "{2 keys}"
    page.b.click("#catbody .rvjson details details > summary")          # the tree folds and unfolds
    assert page.js("document.querySelector('#catbody .rvjson details details').open") is True
    if where:
        page.b.shot(where / "artifact-file-json-tree-1280x700.png")
    back(page)

    open_file(page, "table.csv")
    assert page.js("Array.from(document.querySelectorAll('#catbody [data-shelfviewer] .rvtable tr'), r => Array.from(r.children, c => c.textContent))") == [["name", "count"], ["first", "1"], ["second", "2"]]
    back(page)

    page.b.expect_failed("/view?name=made-up-program", 404)          # the fake backend has no made-up run: the frames ask the right address and get its 404
    for name in ("notes.md", "page.html", "picture.png"):          # a document, a page, a picture: the Files tab's /view, in a frame that runs no script
        page.js(f"document.querySelector('#catbody [data-shelffile={json.dumps(name)}]').click()")
        page.b.wait_for("!!document.querySelector('#catbody [data-shelfviewer] iframe[data-shelfframe]')")
        frame = page.js("(() => { const f = document.querySelector('#catbody [data-shelfviewer] iframe'); return [f.getAttribute('sandbox'), f.getAttribute('src'), f.getBoundingClientRect().height > 100]; })()")
        assert frame == ["", f"/view?name=made-up-program%2F{name}&run={PROGRAM_RUN}&dept={DEPT}", True], name
        back(page)
    assert len(page.js("window.__asked")) == 3, "a framed file is not also fetched as text"

    page.js("document.querySelector('#catbody [data-shelffile=\"tool.bin\"]').click()")
    page.b.wait_for("!!document.querySelector('#catbody [data-shelfviewer=\"tool.bin\"]')")
    assert page.js("document.querySelector('#catbody [data-shelfviewer] .rvnote').textContent") == "No preview for this kind of file."
    back(page)

    page.js("document.querySelector('#catbody [data-shelffile=\"test_main.py\"]').click()")          # a second file replaces the first: one viewer at a time
    page.b.wait_for("!!document.querySelector('#catbody [data-shelfviewer=\"test_main.py\"] .rvcode')")
    assert page.js("document.querySelectorAll('#catbody [data-shelfviewer]').length") == 1
    assert page.b.console_errors == []


@browser_only
def test_a_long_file_shows_its_first_part_and_show_all_draws_the_rest(library):
    page = open_program(library)
    open_file(page, "big.txt")
    first = page.js("(() => { const t = document.querySelector('#catbody [data-shelfviewer] .rvtext').textContent, n = document.querySelector('#catbody [data-shelfpart]'); return [t.length, t.startsWith('line 0'), t.includes('line 39999'), n.textContent]; })()")
    assert 90000 < first[0] <= 100000 and first[1] is True and first[2] is False, first[:3]
    assert first[3].startswith("Showing the first 100 KB of 4") and first[3].endswith("Show all")
    box = page.box("#catbody [data-shelfviewer] .rvtext")
    assert box["scroll"] > box["client"] and box["bottom"] <= 700 + 1 or page.box("#catbody .agpane")["scroll"] > page.box("#catbody .agpane")["client"], "the text scrolls in the pane"
    where = shots_dir()
    if where:
        page.b.shot(where / "artifact-file-long-text-first-part-1280x700.png")
    page.js("document.querySelector('#catbody [data-shelfall]').click()")
    page.b.wait_for("!document.querySelector('#catbody [data-shelfall]')")
    rest = page.js("(() => { const t = document.querySelector('#catbody [data-shelfviewer] .rvtext').textContent; return [t.length > 400000, t.endsWith('line 39999')]; })()")
    assert rest == [True, True]


@browser_only
def test_a_file_the_server_does_not_serve_says_so_and_nothing_else_is_asked(library):
    """The page asks only for a name the server's own list gave it; when the server refuses (a file over 2 MB, or one not in the run's list), the pane says so."""
    page = open_program(library)
    page.js("document.querySelector('#catbody [data-shelffile=\"big.txt\"]').dataset.shelffile = '../outside.txt'")          # a name that is not a plain path: nothing opens, nothing is asked
    page.js("document.querySelector('#catbody [data-shelffile=\"../outside.txt\"]').click()")
    assert page.js("[document.querySelectorAll('#catbody [data-shelfviewer]').length, window.__asked.length]") == [0, 0]
    page.js("document.querySelector('#catbody [data-shelffile=\"main.py\"]').dataset.shelffile = 'missing.py'")                # a plain name the server has no file for: 404
    page.js("document.querySelector('#catbody [data-shelffile=\"missing.py\"]').click()")
    page.b.wait_for("(document.querySelector('#catbody [data-shelfviewer] .rvnote') || {}).textContent === \"This file can't be shown here (it may be over 2 MB).\"")
    assert page.js("window.__asked") == [f"/api/artifact?name=made-up-program%2Fmissing.py&run={PROGRAM_RUN}"]


# ---------------------------------------------------------------------------------------------------------------------
# a program's scripts, in groups
# ---------------------------------------------------------------------------------------------------------------------
@browser_only
def test_a_programs_files_are_grouped_with_its_scripts_first(library):
    page = open_program(library)
    page.b.wait_for("!!document.querySelector('#catbody [data-shelfrole=\"entry\"]')")          # the recorded facts came (their own request, D477)
    asked = page.js("window.__program")
    assert len(asked) == 1 and asked[0].startswith("/api/artifact/program?run=j2-") and "&type=" in asked[0] and "&dept=" in asked[0], "asked once, when the detail opened, for this team"
    groups = page.js("""Array.from(document.querySelectorAll('#catbody [data-shelfhuman="files"] [data-shelfgroup]'), g => [g.dataset.shelfgroup, g.querySelector('h5').textContent,
        Array.from(g.querySelectorAll('li'), li => [li.dataset.shelffilepath, li.dataset.shelfrole || ""])])""")
    assert [g[0] for g in groups] == ["scripts", "documents", "data", "other"], "Scripts is above the other files"
    assert groups[0][1] == "Scripts (4)"
    assert groups[0][2] == [["start_here.py", "entry"], ["checks.py", "test"], ["main.py", "code"], ["test_main.py", "code"]], "the run's entry and test first; main.py and test_main.py are plain code"
    assert [p for p, _ in groups[1][2]] == ["notes.md", "page.html", "big.txt"] and groups[1][1] == "Documents (3)"
    assert [p for p, _ in groups[2][2]] == ["data.json", "table.csv", "settings.yaml"] and groups[2][1] == "Data and settings (3)"
    assert [p for p, _ in groups[3][2]] == ["picture.png", "tool.bin"] and groups[3][1] == "Other files (2)"
    entry = page.js("document.querySelector('#catbody [data-shelfrole=\"entry\"]').innerText.replace(/\\s+/g, ' ').trim()")
    assert entry.startswith("start_here.py entry script runs with python3 start_here.py \u00b7 last real run: partial, ") and "1999" in entry
    test = page.js("document.querySelector('#catbody [data-shelfrole=\"test\"]').innerText.replace(/\\s+/g, ' ').trim()")
    assert test.startswith("checks.py test script passed") and test.endswith("python3 checks.py exited 0 in the sandbox (OK)")
    again = page.js("document.querySelector('#catbody [data-shelfrerun]').innerText.replace(/\\s+/g, ' ').trim()")
    assert again.startswith("It ran in /made/up/folder. It was given: MADE_UP_KEY_FILE (names only).")
    where = shots_dir()
    if where:
        page.b.shot(where / "program-scripts-section-1280x700.png")
    open_file(page, "start_here.py")          # a script opens in the viewer like any file (the made-up run has no text for it: the pane says so)
    assert page.js("document.querySelector('#catbody [data-shelfviewer] .rvhead b').textContent") == "start_here.py"
    back(page)
    assert page.js("document.querySelectorAll('#catbody [data-shelfgroup]').length") == 4 and page.js("document.activeElement.dataset.shelffile") == "start_here.py"
    pick(page, "Made-up folder of files")          # another artifact and back: the facts are not asked for twice
    pick(page, "Made-up program")
    page.b.click('#catbody [data-shelftab="human"]')
    page.b.wait_for("!!document.querySelector('#catbody [data-shelfrole=\"entry\"]')")
    assert len(page.js("window.__program")) == 1
    assert page.b.console_errors == []


@browser_only
def test_the_list_of_artifacts_asks_for_no_programs_facts(library):
    """D477: the catalog list carries only `is_program`; nothing is asked for until a program's files are shown."""
    page = library.open("artifacts", 1280, 700)
    page.b.wait_for("window.LibraryExt !== undefined && LibraryExt.state().started === true && window.ResultView !== undefined && window.RunResult !== undefined")
    page.js(MADE_UP_FILES)
    assert "Program, 12 files" in page.js("document.querySelector('#catbody .aglist').innerText"), "the row says it is a program from the flag alone"
    pick(page, "Made-up folder of files")
    page.b.click('#catbody [data-shelftab="human"]')
    page.b.wait_for(f"document.querySelectorAll('#catbody [data-shelffile]').length === {FILES}")
    assert page.js("window.__program") == []


@browser_only
def test_an_artifact_that_is_not_a_program_keeps_its_flat_list_of_files(library):
    page = library.open("artifacts", 1280, 700)
    page.b.wait_for("window.LibraryExt !== undefined && LibraryExt.state().started === true")
    pick(page, "Made-up folder of files")
    page.b.click('#catbody [data-shelftab="human"]')
    page.b.wait_for(f"document.querySelectorAll('#catbody [data-shelffile]').length === {FILES}")
    assert page.js("document.querySelectorAll('#catbody [data-shelfgroup]').length") == 0


# ---------------------------------------------------------------------------------------------------------------------
# the Workflow outputs shelf: its items, and why it is empty when it is
# ---------------------------------------------------------------------------------------------------------------------
@browser_only
def test_the_workflow_outputs_shelf_shows_the_outputs_the_catalog_lists(library):
    page = library.open("outputs", 1280, 700)
    assert page.js("document.getElementById('wtitle').textContent") == "Workflow outputs" and page.js("document.getElementById('wcnt').textContent") == "40 outputs"
    rows = page.js("Array.from(document.querySelectorAll('#catbody .aglist .agrow .agt b'), b => b.textContent)")
    assert len(rows) == 40 and rows[0] == "Made-up output 0" and rows[-1] == "Made-up output 39"
    assert page.js("document.querySelector('#catbody .agpane h2').textContent").startswith("Made-up output 0")
    assert page.js("document.querySelector('#catbody [data-outtext]').textContent").startswith("Line 0 of a made-up output.")
    page.js("document.querySelectorAll('#catbody .aglist .agrow')[3].click()")
    page.b.wait_for("document.querySelector('#catbody .agpane h2').textContent.startsWith('Made-up output 3')")
    where = shots_dir()
    if where:
        page.b.shot(where / "workflow-outputs-shelf-with-items-1280x700.png")


@browser_only
def test_an_empty_workflow_outputs_shelf_says_why_nothing_is_shown(empty_library):
    page = empty_library.open("outputs", 1280, 700)
    assert page.js("document.getElementById('wcnt').textContent") == "0 outputs"
    assert page.js("document.querySelector('#catbody .aglist').innerText.trim()") == "Nothing is kept here yet."
    said = page.js("document.querySelector('#catbody .agpane [data-shelfempty=\"outputs\"]').innerText.trim()")
    assert said == ("No workflow output is kept here yet. An output is added when its workflow\u2019s checks pass, in a run started with this version of the app or a later one. "
                    "Work from earlier runs is on the Artifacts shelf.")
    assert "Nothing to show" not in page.js("document.getElementById('pane-catalog').innerText")
    where = shots_dir()
    if where:
        page.b.shot(where / "workflow-outputs-shelf-empty-1280x700.png")


@browser_only
def test_a_search_that_matches_no_workflow_output_says_that(library):
    page = library.open("outputs", 1280, 700)
    page.b.type("#catq", "zzzz no such thing")
    page.b.wait_for("document.querySelectorAll('#catbody .aglist .agrow').length === 0")
    assert page.js("[document.querySelector('#catbody .aglist').innerText.trim(), document.querySelector('#catbody .agpane').innerText.trim()]") == ["Nothing matches your search or filter."] * 2
