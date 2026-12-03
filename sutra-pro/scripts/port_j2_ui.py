#!/usr/bin/env python3
"""Port J2's department page to the app (docs/design/ui.md section 5; docs/design/j2-sync-4.md part 4, D136 and D137).

The J2 source is the folder `prototypes/j2` of this repository, at a pinned commit, extracted (never the working tree: an edited
file would be ported) into a new, empty folder:

    export J2SRC="$(mktemp -d)"
    git archive <commit> prototypes/j2 | tar -x --strip-components=2 -C "$J2SRC"

    scripts/py scripts/port_j2_ui.py --j2 "$J2SRC" --commit <commit>            # write the ported files
    scripts/py scripts/port_j2_ui.py --j2 "$J2SRC" --commit <commit> --check    # write nothing; exit 1 when the committed files
                                                                               # differ from a fresh port
    scripts/py scripts/port_j2_ui.py --e13-json                                 # the E13 wording pairs as JSON (page_render.test.js)

`--j2` is always such an extraction. `--commit` names the commit it was taken from: a `git archive` folder is not a repository, so
the script cannot ask git; without the flag it asks git about the folder and says "unknown" when that fails.

The page is J2's `j2_ui.html` with 105 edits (E1 to E13, E19 to E27, E30, E31, E32, E34, E35, E36, E37, E38, E39, E40, E41, E42, E43, E44, E45; no E28 or E29, deleted in D452; the letters E2a to E2c, E9b, E20a to E20i with E20f1 and E20f2, E24a to E24f, E25a to E25d, E26a to E26c, E27a to E27e, E30a to E30d, E32a to E32f, E34a, E34b, E35a to E35i, E36a to E36j, E37a to E37d, E38a, E38b, E39a to E39d, E40a, E40b, E41, E42a, E42b, E43, E44a to E44c and E45a, E45b count). Every edit is `Edit(id, old, new, count)`:
`old` is a literal or a compiled regex and `count` is the number of places it must match in J2's file. Every count is checked against
J2's own text first, so no edit anchors on another edit's output. A count that is not met means J2 changed under the port: the port
stops, names every edit that no longer matches and writes nothing. Re-port; never hand-edit the copy.

What it writes, under `sutra_app/ui/` of the repository the script lives in (or `--root`):
    pages/j2_ui.html            the page after the 105 edits
    pages/j2_ui_render.js       J2's render harness, three small changes (sutra_ctx.js runs first; d3 and its tag test move)
    pages/j2_graph_layout.js    J2's layout harness, one change (sutra_ctx.js runs first)
    static/css/j2.css           the page's `<style>` block, byte for byte (the leading newline included)
    static/vendor/              d3.min.js, d3-LICENSE and README.md, byte for byte

Home and the console do not take `j2.css`: they link `static/css/j2-shell.css`, a Sutra-owned copy of the previous sheet that this
script never writes (D138).

J2 is only read, never written, and the port is deterministic (no clock, no random): two runs give the same bytes.
Exit codes: 0 ported or in step, 1 J2 drifted or the committed files differ, 2 not an extraction of prototypes/j2.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

REPO = Path(__file__).resolve().parent.parent
UI_DIR = Path("sutra_app") / "ui"      # where the outputs go, relative to the repository root

# J2 files read, relative to the extraction of prototypes/j2
J2_PAGE = "j2_ui.html"
J2_RENDER = "j2_ui_render.js"
J2_LAYOUT = "j2_graph_layout.js"
J2_VENDOR = ("d3.min.js", "d3-LICENSE", "README.md")
J2_FILES = (J2_PAGE, J2_RENDER, J2_LAYOUT, *(f"vendor/{name}" for name in J2_VENDOR))

# The modules the department page loads after its own script, in this order (E12); all under /ui/js/.
MODULES = ("avatars", "sutra_events", "graph_layout", "chart_marks", "graph_render", "graph_view", "orgchart_view", "fnode_view",
           "chat_view", "node_panel", "function_chat", "output_pick", "budget_chip", "chat_search", "attach_bar", "start_files", "project_context_view", "result_view", "dept_ext")

SANDBOX = "allow-scripts allow-forms allow-popups"      # the second layer behind the engine's sandbox header (S3-web-14)


class PortError(Exception):
    """The port cannot run (not an extraction of prototypes/j2)."""


class DriftError(PortError):
    """J2 changed: one or more edits no longer match the stated number of places."""


class Edit(NamedTuple):
    id: str
    old: str | re.Pattern[str]              # a literal, or a compiled regex (then `new` is a match template: \1, \g<name>)
    new: str
    count: int                              # how many places `old` must match in J2's file

    def found(self, text: str) -> int:
        return len(self.old.findall(text)) if isinstance(self.old, re.Pattern) else text.count(self.old)

    def apply(self, text: str) -> str:
        if isinstance(self.old, re.Pattern):
            return self.old.sub(lambda match: match.expand(self.new), text)
        return text.replace(self.old, self.new)


def _lines(*parts: str) -> str:
    return "\n".join(parts)


# ----------------------------------------------------------------------------------------------------------------------
# E1: the Google Fonts link and the `<style>` block (J2 lines 7-668) become three style sheets, the boot marker and the
# context script. The pattern also captures the block's inner text, which is j2.css. It ends at the first-paint theme
# script, so the `<style>` that J2's page script writes into generated SVG (a string, far below) can never match.
# Home and the console link j2-shell.css instead (D138); the team page is the only one that takes the regenerated j2.css.
# ----------------------------------------------------------------------------------------------------------------------
STYLE_BLOCK = re.compile(
    r'<link rel="stylesheet" href="https://fonts\.googleapis\.com/[^"]*">\n<style>(?P<css>.*?)</style>\n(?=<script>/\* the viewer)',
    re.DOTALL,
)
E1_NEW = _lines(
    '<link rel="stylesheet" href="/ui/css/j2.css">',
    '<link rel="stylesheet" href="/ui/css/sutra-graph.css"><link rel="stylesheet" href="/ui/css/sutra-panel.css">',
    "<!--SUTRA-BOOT-->",
    '<script src="/ui/js/sutra_ctx.js"></script>',
    "",
)

# E13: the Priorities tab says "ranked"; the final function-node spec (FN-28) and the owner's rule say Priority prices and
# never orders. Four literal pairs with their counts (internal names such as `ranked`, `TRANK` and `rank` stay). "no ranking
# records" is in three places now: the tab's own empty line, its status and the rail's status line (`railStatus`). The parity
# test applies the same pairs to J2's goldens, so it imports them from here.
E13_WORDS: tuple[tuple[str, str, int], ...] = (
    ("How the Prioritiser ranked the work each cycle", "How the Prioritiser priced the work each cycle", 1),
    ("no ranking records", "no pricing records", 3),
    ("No ranking records in this run", "No pricing records in this run", 1),
    ("Funded, in the order it ranked them", "Funded, in registration order; Coordination sets the run order", 1),
)

# E7: the strip at the top of the icon rail (D137, design 4.3): the way back to Home, the team's name and the two Sutra views.
# It sits outside `#railsub`, so J2's flyout model never lists it and nothing is shown twice; it is inside `.tabs`, so J2's own
# handlers open the two panes (`showTab`, `setView`) and `aria-selected` follows `showTab`. `.ri` and `.rlbl` give the buttons
# J2's size and hover label. The icons carry their own stroke attributes, so they draw before any style sheet rule applies.
_ICON = 'viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"'
E7_STRIP = _lines(
    '  <div class="railhome">',
    '    <a class="ri s-home" href="/" id="to-home" aria-label="All teams, back to Home" data-name="All teams" data-role="back to Home">'
    f'<svg {_ICON}><path d="M32 24H15M23 15l-9 9 9 9"/></svg>'
    '<span class="rlbl" aria-hidden="true">All teams<small>back to Home</small></span></a>',
    '    <b class="rdept" id="deptchip"></b>',
    '    <button type="button" role="tab" class="ri s-graph" data-tab="graph" aria-selected="false"'
    ' aria-label="Workflow graph, the team\'s nodes and their chats" data-name="Workflow graph" data-role="the team\'s nodes and their chats">'
    f'<svg {_ICON}><circle cx="12" cy="13" r="5"/><circle cx="36" cy="13" r="5"/><circle cx="24" cy="36" r="5"/><path d="M17 13h14M15 18l7 14M33 18l-7 14"/></svg>'
    '<span class="rlbl" aria-hidden="true">Workflow graph<small>the team\'s nodes and their chats</small></span></button>',
    '    <button type="button" role="tab" class="ri s-org" data-tab="orgchart" aria-selected="false"'
    ' aria-label="Org chart, every team and how they connect" data-name="Org chart" data-role="every team and how they connect">'
    f'<svg {_ICON}><rect x="16" y="7" width="16" height="11" rx="2.5"/><rect x="5" y="31" width="16" height="11" rx="2.5"/>'
    '<rect x="27" y="31" width="16" height="11" rx="2.5"/><path d="M24 18v6M13 31v-7h22v7"/></svg>'
    '<span class="rlbl" aria-hidden="true">Org chart<small>every team and how they connect</small></span></button>',
    "  </div>",
    '  <div class="rsep" aria-hidden="true"></div>',
    "",
)

_RAIL_NAV = '<nav class="rail tabs" id="rail" aria-label="Detailed view sections">\n'
_SVIEW_OPEN = '<div id="sview">\n  <section class="sland" id="sland" aria-label="Start">'
_AGENT_DRAWER = '<aside id="agentdrawer" class="agentdrawer" hidden role="dialog" aria-labelledby="adtitle"></aside>'
_E6A_OLD = ('document.querySelector("#dview .wbar").hidden = name === "map"; document.querySelector("#dview .work").classList.toggle("mapfit", name === "map");'
            " railReveal(name);")
_E6A_NEW = ('const full = name === "map" || name === "graph" || name === "orgchart"; document.querySelector("#dview .wbar").hidden = full;'
            ' document.querySelector("#dview .work").classList.toggle("mapfit", full); railReveal(name);')
_E6B_OLD = '"report","rundetails","runsettings"].forEach(t => $("pane-"+t).hidden = t !== name);'
_E9B_OLD = '!$("detail").open && $("agentdrawer").hidden) chatSet(false);'
_E21_OLD = _lines("for (const k of Object.keys(FEED)) delete FEED[k]; Object.assign(FEED, v); } } catch (e) {}", "  paintFeed();")
_LIBRARY_PATH = "location.pathname === \"/library\""
# E23: the studio adds a Google Fonts link to a generated document when it can read the frame (sFrameSetup). The app has no CDN and no web font
# (UI-D3, the same reason E1 drops J2's own link), and under the frame sandbox (D83) the document cannot be read, so the line never ran here.
_E23_OLD = ('{ const fl = d.createElement("link"); fl.rel = "stylesheet"; '
            'fl.href = "https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&display=swap"; '
            '(d.head || d.body).appendChild(fl); }')

SCREW_J2 = re.compile(r'  const th = s\.thinking.*?\n(  const qp = .*?\n)(  if \(open\)\{.*?\n).*?    if \(qp && qp\.person === k\)\{ const b = (.*?\n)'
                      r'.*?(?=  \["mira", "kabir", "dev", "nora"\]\.forEach)', re.S)
SCREW = _lines(
    '  const L = liveLines(s), open = needsYou(s).length > 0 && s.status !== "running" && !s.saved, t = {};      // liveLines first: a new run clears LIVE (R2-1)',
    "  SKEYS.forEach(k => t[k] = {k, busy: false, ask: false, parts: M.parts.filter(p => p.person === k),      // E32 (D453, D456): the last live what, else their own last line of the team stream, else the step if it is theirs",
    '    line: (s.status === "running" && LIVE.last[k]) || liveSaid(s, k)});',
    r"\1\2  if (qp){ const m = t[qp.person], b = \3"
    "  L.forEach(l => { if (l.p && !t[l.p].ask){ t[l.p].busy = true; t[l.p].line = l.what; } });      // E32 (D453): what the live agents do, from agent_live.json",
    "")
PAGE_EDITS: tuple[Edit, ...] = (
    Edit("E1", STYLE_BLOCK, E1_NEW, 1),
    # E2: the two preview iframes get a sandbox (no allow-same-origin: a generated page cannot read the page's token, D83). `frame` also gets
    # data-src (sutra_ctx.js sets src plus ?dept= at DOMContentLoaded); `sframe` has no src in J2's markup, the page sets it with runQ() (E4)
    Edit("E2a", re.compile(r'<iframe id="frame" title="([^"]*)" src="/site/latest"></iframe>'),
         rf'<iframe id="frame" title="\1" data-src="/site/latest" sandbox="{SANDBOX}"></iframe>', 1),
    Edit("E2b", '<iframe id="sframe" title="Your result"></iframe>',
         f'<iframe id="sframe" title="Your result" sandbox="{SANDBOX}"></iframe>', 1),
    # E2c: the studio loads a new version into a second frame behind the first and swaps the two (their ids change places), so both get it
    Edit("E2c", '<iframe id="sframe2" class="next" title="Your result, next version" tabindex="-1" aria-hidden="true"></iframe>',
         f'<iframe id="sframe2" class="next" title="Your result, next version" tabindex="-1" aria-hidden="true" sandbox="{SANDBOX}"></iframe>', 1),
    # E3: d3 is served under /ui/vendor/; the relative path would resolve to /d/{dept}/vendor/
    Edit("E3", '<script src="vendor/d3.min.js"></script>', '<script src="/ui/vendor/d3.min.js"></script>', 1),
    # E4: the one place every URL-in-HTML site takes the run from now also carries the department
    Edit("E4", 'const runQ = () => viewRun ? "&run=" + encodeURIComponent(viewRun) : "";',
         'const runQ = () => (viewRun ? "&run=" + encodeURIComponent(viewRun) : "")'
         ' + (SutraCtx.dept ? "&dept=" + encodeURIComponent(SutraCtx.dept) : "");', 1),
    # E5: a strip at the top of the Simple view (above the start page and above the studio): back to All teams and the team's name. Its class is
    # not `shome`: J2's studio has a button of that name in its top bar ("New project") with a generic rule for it.
    Edit("E5", _SVIEW_OPEN,
         _lines('<div id="sview">',
                '  <div class="steamstrip"><a href="/" id="to-home-s">← All teams</a><b id="deptchip-s"></b></div>',
                '  <section class="sland" id="sland" aria-label="Start">'), 1),
    # E6: showTab knows the two new panes, gives them the whole work area (no title bar, like the Map) and tells SutraCtx
    Edit("E6a", _E6A_OLD, _E6A_NEW, 1),
    Edit("E6b", _E6B_OLD, _lines('"report","rundetails","runsettings","graph","orgchart"].forEach(t => $("pane-"+t).hidden = t !== name);',
                                 "  SutraCtx.tab(name);"), 1),
    # E7: the rail gets the way back to Home, the team's name and the two new tabs (outside #railsub: no RAILSEC edit)
    Edit("E7", _RAIL_NAV, _RAIL_NAV + E7_STRIP, 1),
    # E8: the two panes, after #pane-map
    Edit("E8", '    <div class="pane" id="pane-map"></div>\n',
         '    <div class="pane" id="pane-map"></div>\n'
         '    <div class="pane" id="pane-graph" hidden></div><div class="pane" id="pane-orgchart" hidden></div>\n', 1),
    # E9: the node panel, after the Agent drawer
    Edit("E9", _AGENT_DRAWER, _AGENT_DRAWER + '\n<aside id="nodepanel" class="agentdrawer" hidden role="dialog" aria-labelledby="nptitle"></aside>', 1),
    # E9b: Esc with the node panel open closes only the node panel (J2's own handler would close the chat panel behind it too)
    Edit("E9b", _E9B_OLD, '!$("detail").open && $("agentdrawer").hidden && !document.body.classList.contains("nodeopen")) chatSet(false);', 1),
    # E10: Map pins per department (two departments' live runs must not share pins)
    Edit("E10", 'return `j2pos:${(typeof viewRun !== "undefined" && viewRun) || "live"}:${v}`;',
         'return `j2pos:${SutraCtx.dept}:${(typeof viewRun !== "undefined" && viewRun) || "live"}:${v}`;', 1),
    # E11: a function chip opens the node panel when it wants it
    Edit("E11", "async function openAgent(id){\n",
         "async function openAgent(id){\n  if (window.NodePanel && NodePanel.wants(id)) return NodePanel.openFunction(id);\n", 1),
    # E12: the new modules, after the page script and before </body>
    Edit("E12", "</script>\n</body>",
         "</script>\n" + "".join(f'<script src="/ui/js/{name}.js"></script>\n' for name in MODULES) + "</body>", 1),
    # E13: Priorities wording (four pairs)
    *(Edit(f"E13{letter}", old, new, count) for letter, (old, new, count) in zip("abcd", E13_WORDS)),
    # E19: the place for the per-request output choice on the start page (D139): first in its row of options, beside "Decide for me" (the chips are
    # examples that fill the box, and sit inside the form next to Start); the module output_pick.js fills it
    Edit("E19", '<div class="slrow">', '<div class="slrow"><div class="soutpick" id="soutpick"></div>', 1),
    # E20: the template library is a page of the team, not of the root (D141): every root path J2 builds goes through SutraCtx
    Edit("E20a", "`/library?q=${encodeURIComponent(t.name)}`", "`${SutraCtx.libraryPath}?q=${encodeURIComponent(t.name)}`", 1),
    Edit("E20b", "const libHref = (art, sec, name, ver) => `/library?open=", "const libHref = (art, sec, name, ver) => `${SutraCtx.libraryPath}?open=", 1),
    Edit("E20c", "const runHref = id => `/?run=${encodeURIComponent(id)}&view=detail&tab=library`;",
         "const runHref = id => `${SutraCtx.pagePath}?run=${encodeURIComponent(id)}&view=detail&tab=library`;", 1),
    Edit("E20d", _LIBRARY_PATH, "SutraCtx.onLibrary()", 2),       # `setView` and the catalog's `CAT.on`
    Edit("E20e", "const back = view => `/?${viewRun", "const back = view => `${SutraCtx.pagePath}?${viewRun", 1),
    # E20f: the Artifacts and Artifact templates buttons of the run list (J2 sync 6 made the one anchor two buttons)
    Edit("E20f1", 'data-catgo="/library?view=artifacts${rq}"', 'data-catgo="${SutraCtx.libraryPath}?view=artifacts${rq}"', 1),
    Edit("E20f2", 'data-catgo="/library?view=templates${rq}"', 'data-catgo="${SutraCtx.libraryPath}?view=templates${rq}"', 1),
    # the studio's start page: a static link (no script can write the team into markup, so it is relative: /d/<id>/ gives /d/<id>/library, and
    # J2's own root gives /library), the Recent work list, and New project, which goes back to the start page
    Edit("E20g", '<a class="slq" href="/library?view=detail">Template library</a>', '<a class="slq" href="library?view=detail">Template library</a>', 1),
    Edit("E20h", '`<a href="/?run=${encodeURIComponent(x.id)}&view=simple">', '`<a href="${SutraCtx.pagePath}?run=${encodeURIComponent(x.id)}&view=simple">', 1),
    Edit("E20i", 'location.href = "/?view=simple"', 'location.href = SutraCtx.pagePath + "?view=simple"', 2),
    # E21: the function chat's questions and answers are lines of the function's own session (D148): loadFeed fills J2's QA list from it
    Edit("E21", _E21_OLD,
         _lines("for (const k of Object.keys(FEED)) delete FEED[k]; Object.assign(FEED, v); } } catch (e) {}",
                "  try { if (window.FunctionChat) await FunctionChat.hydrate(QA, CHATFN, viewRun); } catch (e) {}",
                "  paintFeed();"), 1),
    # E22: J2's own hint of the Run settings item still says the pane has "what to build"; it has Appearance and the saved runs
    Edit("E22", 'runsettings: "appearance, what to build, saved runs"};', 'runsettings: "appearance and saved runs"};', 1),
    Edit("E23", _E23_OLD, "/* no web fonts in the app (UI-D3): the studio's Google Fonts link is not added to a generated document */", 1),
    # E24 (sync 6, D191): the root-absolute URLs of the shelves and of the run templates; each would leave the team's page for the studio's root.
    # E24c and E24f take the place of the studio pin's E20j and E20k (the same two anchors, written out in full)
    Edit("E24a", 'const shelfHref = (view, open, extra) => `/library?view=', 'const shelfHref = (view, open, extra) => `${SutraCtx.libraryPath}?view=', 1),
    Edit("E24b", 'history.replaceState(history.state, "", "/library?" + q.toString()', 'history.replaceState(history.state, "", SutraCtx.libraryPath + "?" + q.toString()', 1),
    Edit("E24c", '<a href="/library?view=templates&rt=${encodeURIComponent(u.id)}" data-rtlink="1">',
         '<a href="${SutraCtx.libraryPath}?view=templates&rt=${encodeURIComponent(u.id)}" data-rtlink="1">', 1),
    Edit("E24d", '`<a href="${esc(`/library?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}">${esc(s.made_by.run)}</a>` : nr',
         '`<a href="${esc(`${SutraCtx.libraryPath}?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}">${esc(s.made_by.run)}</a>` : nr', 1),
    Edit("E24e", '`<a href="${esc(`/library?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}">${esc(s.made_by.run)}</a> ${esc(s.made_by.workflow',
         '`<a href="${esc(`${SutraCtx.libraryPath}?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}">${esc(s.made_by.run)}</a> ${esc(s.made_by.workflow', 1),
    Edit("E24f", 'const rtHref = (id, keys) => `/?view=simple&template=', 'const rtHref = (id, keys) => `${SutraCtx.pagePath}?view=simple&template=', 1),
    # E25 (D423, amends D251 and D252): the start page's Budget chip (budget_chip.js) in dollars (API price): the team's own budget (GET
    # /api/engine/settings?dept=, effective.usd_budget), drawn once that answers; half, double or a typed amount go with this request only as
    # `usd_budget` (the route makes it the task setting J2_USD_BUDGET). Nothing is sent for the team default.
    Edit("E25a", '<div class="schips" id="schips"></div><button class="sgo" id="lsend" type="submit"',
         '<div class="schips" id="schips"></div><span id="lbudget" style="font-size:13px"></span><button class="sgo" id="lsend" type="submit"', 1),
    Edit("E25b", "async function sendText(text){", "async function sendText(text, usdBudget){", 1),
    Edit("E25c", "body:JSON.stringify(RTNEW.id && !RTNEW.sent ? {text, template: RTNEW.id, workflows: RTNEW.keys} : {text})",
         "body:JSON.stringify({...(RTNEW.id && !RTNEW.sent ? {text, template: RTNEW.id, workflows: RTNEW.keys} : {text}), ...(usdBudget ? {usd_budget: usdBudget} : {}), ...(window.StartFiles ? StartFiles.fields() : {})})", 1),     # E30 (D451): + the files of this send, only when it has some
    Edit("E25d", '$("lform").addEventListener("submit", e => { e.preventDefault(); const t = $("lbox").value.trim(); if (!t) return; $("lbox").value = ""; '
                 '$("lsend").disabled = true; sendText(t); });',
         _lines(
             "// E25 (D423): the Budget chip in dollars (API price); null is the team's own budget, so nothing is sent",
             "let LCHIP = null;",
             'document.addEventListener("DOMContentLoaded", () => { if (!window.BudgetChip || !$("lbudget")) return;',
             '  SutraCtx.api.get("/api/engine/settings", {dept: SutraCtx.dept}).then(s => { const v = s && s.effective && s.effective.usd_budget;',
             '    if (Number.isFinite(v)) LCHIP = BudgetChip.mount($("lbudget"), v, "team"); }).catch(() => {}); });',
             '$("lform").addEventListener("submit", e => { e.preventDefault(); const t = $("lbox").value.trim(); if (!t) return; const b = LCHIP ? LCHIP.value() : null; '
             '$("lbox").value = ""; $("lsend").disabled = true; sendText(t, b); if (LCHIP) LCHIP.reset(); });'), 1),
    # E26 (D420): the studio's send button is Stop while the team's run is live: always while it works (the box is disabled), and while it waits
    # for an answer until the owner types. Stop asks first, then calls the existing stop ladder (POST /api/tasks/{id}/stop, no force).
    Edit("E26a", '<button class="sgo" id="ssend" type="submit" aria-label="Send"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
                 'stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></form>',
         '<button class="sgo" id="ssend" type="submit" aria-label="Send"><svg data-icon="send" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
         'stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg><svg data-icon="stop" width="13" height="13" '
         'viewBox="0 0 24 24" aria-hidden="true" style="display:none"><rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor"/></svg></button></form>', 1),
    Edit("E26b", '$("sbox").disabled = $("ssend").disabled = busy;',
         'const stop = sStopOn(s); $("sbox").disabled = busy; $("ssend").disabled = busy && !stop; sStopMode(stop);      // E26 (D420)', 1),
    Edit("E26c", '$("sform").addEventListener("submit", e => { e.preventDefault(); const t = $("sbox").value.trim(); if (!t || $("sbox").disabled) return; '
                 '$("sbox").value = ""; sendText(t); });',
         _lines(
             "// E26 (D420): Stop while this team's run is live (not a saved run): always while it works, and while it waits for an answer only",
             "// until the owner types. Stop asks first, then calls the stop ladder once; 409 means the run already ended: refresh only",
             'function sStopOn(s){ return !!s && !s.saved && (s.status === "running" || (!!s.paused && !$("sbox").value.trim())); }',
             'function sStopMode(on){ const b = $("ssend"); b.dataset.stop = on ? "1" : ""; b.setAttribute("aria-label", on ? "Stop the run" : "Send");',
             '  b.querySelectorAll("svg[data-icon]").forEach(g => { g.style.display = (g.dataset.icon === "stop") === on ? "" : "none"; }); }',
             "async function sStop(){",
             "  if (!confirm(\"Stop this run? What's built so far is kept.\")) return;",
             "  try {",
             '    const d = await SutraCtx.api.get("/api/departments/" + encodeURIComponent(SutraCtx.dept)), id = d && d.live_task_id;',
             '    if (typeof id === "string" && /^tsk_[0-9a-f]{12}$/.test(id)) await SutraCtx.api.post("/api/tasks/" + id + "/stop", {});',
             '  } catch (e) { if (!e || e.status !== 409){ sToast("Could not stop the run. Try again."); return; } }',
             "  poll();",
             "}",
             '$("sbox").addEventListener("input", () => { if (!state) return; const stop = sStopOn(state); $("ssend").disabled = $("sbox").disabled && !stop; sStopMode(stop); });',
             '$("sform").addEventListener("submit", e => { e.preventDefault(); if ($("ssend").dataset.stop === "1") return sStop(); const t = $("sbox").value.trim(); '
             'if (!t || $("sbox").disabled) return; $("sbox").value = ""; sendText(t); });'), 1),
    # E27 (D423): a dollar raise question's card takes a typed amount (budget_chip.js raiseHtml), the suggested one filled in; it sends
    # "Add $N and keep going", which the engine reads (P26 parse_usd); a bad amount marks the box and sends nothing. The option tail "[adds $Z]"
    # is stripped like the credits one.
    Edit("E27a", '  else h += `<div class="own"><input aria-label="Your answer"', '  else h += sRaise(s, kind, live) + `<div class="own"><input aria-label="Your answer"', 1),
    Edit("E27b", "function sCardClick(e){",
         _lines("function sRaise(s, kind, live){      // E27 (D423): the raise input, only on a live dollar question whose continue option adds dollars",
                '  const q = live && (kind === "limit" || kind === "ruling_budget") && s.paused && (s.paused.questions || [])[0], dollars = q && (q.options || []).some(o => /^(Add|Raise budget by) \$/.test(o));',
                "  const add = dollars ? Math.max(0, ...(q.budget || []).map(Number).filter(Number.isFinite)) : 0;",
                '  return add > 0 && window.BudgetChip ? BudgetChip.raiseHtml(add, "data-raise", !!s.paused.budget_stop) : ""; }',
                "function sCardClick(e){"), 1),
    Edit("E27c", '  const inp = c.querySelector(".own input");\n',
         _lines('  if (b.dataset.raise !== undefined){ const i = c.querySelector(".bchipraisein"), n = window.BudgetChip ? BudgetChip.parse(i && i.value) : null;      // E27',
                '    if (n === null){ if (i) i.setAttribute("aria-invalid", "true"); return; } return sendText("Add $" + n + " and keep going"); }',
                '  const inp = c.querySelector(".own input");', ""), 1),
    Edit("E27d", r"\[adds \d+ (?:units|work credits)[^\]]*\]", r"\[adds (?:\d+ (?:units|work credits)|\$[\d,.]+)[^\]]*\]", 2),
    # E27e (D422 R2-2): the ruling's dollar question is an approval card; it takes a typed amount too, above Approve / Not now
    Edit("E27e", '  if (ok) h += `<div class="acts"><button type="button" class="pri" data-approve="yes">',
         '  if (ok) h += sRaise(s, kind, live) + `<div class="acts"><button type="button" class="pri" data-approve="yes">', 1),
    # E30 (D451): files where work starts. The start box and the follow-up box take files (start_files.js mounts the paperclip in `#lattach` / `#sattach`, the chips in `#lfiles` /
    # `#sfiles`, and holds a send while a chip uploads or failed); `sendText` carries them as `files` (E25c reads StartFiles.fields() in the same tick as the submit) and gives the server's
    # answer to StartFiles.answered, which clears the chips on success and, on a refusal, says why and puts the words back. A send with no file is exactly what it was.
    Edit("E30a", '</textarea>\n        <div class="sbrow">', '</textarea>\n        <div class="sfiles" id="lfiles"></div>\n        <div class="sbrow"><span id="lattach"></span>', 1),
    Edit("E30b", '<form class="scbox" id="sform"><input id="sbox"', '<div class="sfiles" id="sfiles"></div><form class="scbox" id="sform"><span id="sattach"></span><input id="sbox"', 1),
    Edit("E30c", '  if (!text) return;\n  await fetch("/api/say", {method:"POST", headers:{"Content-Type":"application/json"}, ',
         '  if (!text) return;\n  const said = await fetch("/api/say", {method:"POST", headers:{"Content-Type":"application/json"}, ', 1),
    Edit("E30d", "  if (RTNEW.id) RTNEW.sent = true;\n}", "  if (RTNEW.id) RTNEW.sent = true;\n  if (window.StartFiles) StartFiles.answered(said);      // E30 (D451): the files of this send are cleared, or a refusal is said and the words come back\n}", 1),
    # E31 (D452): a real run runs unasked, so the Deliverables' "Run for real" line says whether it ran automatically; a row
    # written before D452 still carries `approved` and says what happened then (review R1-6)
    Edit("E31", '      + ` · ${r.approved ? "approved by you" : "not approved"}</span>',
         '      + ` · ${"approved" in r ? (r.approved ? "approved by you" : "not approved") : r.ran ? "ran automatically" : "did not start"}</span>', 1),
    Edit("E32a", 'const sNum = n => n === 1 ? "one part" : `${n} parts`, sCap = t => t.charAt(0).toUpperCase() + t.slice(1);', _lines(      # E32 (D453): who works now, from agent_live.json; tool lines may be shown, the agents' free text may not. Replaces sNum/sCap
        'const LIVE = {last: {}, line: "", key: ""};',
        'const liveStep = (s, n) => String((s.steps || {})[n || s.step] || "").split(" ").slice(1).join(" ");      // a step\'s name without its code',
        "const STEP_PERSON = {1: \"asha\", 2: \"asha\", 3: \"asha\", 4: \"asha\", 5: \"asha\", 7: \"nora\", 8: \"asha\"};      // whose step it is: planning, pricing, rulings and the workable check are the Client Lead's, Audit is Nora's; building (6) shows each builder's own live line",
        "const liveSaid = (s, k) => { const ev = sTalk(s), x = k ? ev.filter(e => e.who === k).pop() : ev[ev.length - 1];      // between calls: the person's own last team-stream line (k \"\": the run's last line)",
        "  return x ? `${PEOPLE[x.who].name} ${x.text}` : !k || STEP_PERSON[s.step] === k ? liveStep(s) : [\"running\", \"waiting\"].includes(s.status) ? \"Waiting for their turn\" : \"\"; };      // else the step, only on the person whose step it is (D456)",
        "function liveLines(s){",
        '  if (!s || s.status !== "running") return [];',
        '  if (s.run_id !== LIVE.run) Object.assign(LIVE, {run: s.run_id, last: {}, line: ""});      // another run in this tab: nothing of the last one',
        "  const parts = sModel(s).parts;",
        "  return Object.entries(s.live || {}).sort((a, b) => (a[1].since || 0) - (b[1].since || 0)).map(([k, e]) => {",
        "    const part = parts.find(x => (x.workflows || []).includes(k)) || {}, r = typeof RawChat === \"object\" ? RawChat.helpers.personOf(k) : {},      // raw_chat.js PEOPLE: a function's person, else its role title",
        "      named = r.role === k ? r.name : \"\", p = part.person || SKEYS.find(x => PEOPLE[x].name === named) || \"\",",
        "      what = String(e.tool || part.name || liveStep(s, e.step)).slice(0, 120), name = p ? PEOPLE[p].name : named || MAPLABEL.persona[k] || k;",
        "    if (p) LIVE.last[p] = what;",
        "    LIVE.line = what ? `${name}: ${what}` : name;",
        "    return {k, p, what, line: LIVE.line}; });",
        "}",
        'const liveTyping = s => { const L = liveLines(s).map(l => l.line), r = L.length ? L : s.status === "running" ? [LIVE.line || liveStep(s)] : [];',
        '  return r.length ? r.slice(0, 3).map(esc).join("<br>") + (r.length > 3 ? `<br>+${r.length - 3}` : "") : s.status === "waiting" ? "Your turn." : ""; };',
        "const mapLive = m => { const L = liveLines(CTX);      // a copy of the map: a live agent's box shows running",
        '  return {...m, nodes: (m.nodes || []).map(n => L.some(l => n.kind === "function" ? n.id === "fn:" + l.k : n.kind === "engine" && (n.workflows || []).includes(l.k)) ? {...n, status: "running"} : n)}; };'), 1),
    Edit("E32b", SCREW_J2, SCREW, 1),      # the crew: a live agent's person is busy with its what; the fixed sentences and sNum/sCap (only they used them) go
    Edit("E32c", '    $("typing").innerHTML = s.thinking ? `<b style="color:${col(s.thinking)}">${esc(who(s.thinking)[0])}</b> is working…`\n'
         '      : s.status === "running" ? "Working…" : s.status === "waiting" ? "Your turn." : "";\n',
         '    $("typing").innerHTML = liveTyping(s);      // E32 (D453)\n'
         '    const lk = liveLines(s).map(l => l.line).join("\\n"); if (lk !== LIVE.key){ LIVE.key = lk; paintMap(); }      // the Map follows the live lines\n', 1),
    Edit("E32d", "function mapChip(m){\n  const st = m.status || {}, ns = m.nodes || [];\n",
         "function mapChip(m){\n  const st = m.status || {}, ns = m.nodes || [];\n"
         '  if (CTX && CTX.status === "running" && !CTX.paused){ const L = liveLines(CTX), t = L.length ? L[L.length - 1].line : LIVE.line || liveSaid(CTX, ""); if (t) return [t, "running"]; }      // E32 (D453)\n', 1),
    Edit("E32e", 'function paintMap(){ paint($("pane-map"), renderMap(MAP));', 'function paintMap(){ paint($("pane-map"), renderMap(mapLive(MAP)));', 1),
    Edit("E32f", "<script>\nconst WHO = {user:", '<script id="raw_chat-js" src="/ui/js/raw_chat.js"></script>\n<script>\nconst WHO = {user:', 1),      # names on the first poll; dept_ext.js skips its own load (that id)
    # E34: an agent @tag ("@Requester hi") is dropped only at the start of a word, never after a letter, digit or dot, so an
    # email address ("ana.lee@example.ai") keeps its domain in the question cards (PLAIN) and on the Map (mapClean)
    Edit("E34a", r'[/@[\w-]+[,:]?/g, ""]', r'[/(?<![\w.])@[\w-]+[,:]?/g, ""]', 1),
    Edit("E34b", r'.replace(/@[\w-]+[,:]?\s*/g, "")', r'.replace(/(?<![\w.])@[\w-]+[,:]?\s*/g, "")', 1),
    # E35 (D467, SUT-20): what the run has spent against its dollar limit, in the live view: beside the parts built, and in the detailed
    # view's line. "budget reached" keeps its word in the plain texts: it is the reason the run stopped.
    Edit("E35a", "const STAGES = [", 'const usdWords = s => s.usd && s.usd.limit > 0 && window.BudgetChip ? `${BudgetChip.fmt(s.usd.used)} of ${BudgetChip.fmt(s.usd.limit)} spent` : "";      // E35 (D467)\nconst STAGES = [', 1),
    Edit("E35b", 'pk = ph + "|" + p.n + "|" + p.m + "|" + pct;', 'usd = usdWords(s), pk = ph + "|" + p.n + "|" + p.m + "|" + pct + "|" + usd;', 1),
    Edit("E35c", '<small>${p.m ? `${p.n} of ${p.m} parts built` : ""}</small>', '<small>${[p.m ? `${p.n} of ${p.m} parts built` : "", usd].filter(Boolean).join(" · ")}</small>', 1),
    Edit("E35d", '(prioModel(s).total != null ? ` · budget ${prioModel(s).total} credits` : "")', '(usdWords(s) ? ` · ${usdWords(s)} (API price)` : prioModel(s).total != null ? ` · budget ${prioModel(s).total} credits` : "")', 1),
    Edit("E35e", r'[/\bbudgets?\b/gi, "effort"]', r'[/(?<!Raise )\bbudgets?\b(?! reached)/gi, "effort"]', 1),
    # while the run waits at its budget it is not over: the question card says "Raise budget" and "Stop here", and nothing offers "Start over"
    Edit("E35f", 'const failed = s => !!s.error || /^(Crashed|Stopped)/.test(s.outcome || "");', 'const failed = s => !!s.error || (!s.paused && /^(Crashed|Stopped)/.test(s.outcome || ""));      // E35 (D467)', 1),
    Edit("E35g", '"Or say it in your own words…"', '(live && s.paused && s.paused.usd ? "Or type an amount, like $5…" : "Or say it in your own words…")', 1),      # a dollar question: code reads the answer
    Edit("E35h", "artMark(r.ran ? r.exit === 0 : null)", "artMark(r.ran && !r.not_judged ? r.exit === 0 : null)", 1),      # a real run Audit has not judged shows no tick, and says why
    Edit("E35i", '<span class="aev">${esc(r.evidence || "")}</span></span></li>`)}</div>` : "")\n    + artFiles(x); }', '<span class="aev">${esc(r.evidence || "")}${r.not_judged ? esc(` Not judged: ${r.not_judged}.`) : ""}</span></span></li>`)}</div>` : "")\n    + artFiles(x); }', 1),
    # E36 (D475): the workflow-outputs shelf of the library page (D472, written into the page by hand then; recorded here so a fresh
    # port gives the committed page again). Shelf 3 lists every workflow output whose checks passed, from every team (library_artifacts
    # of /api/catalog): its record, its rows and pane, its tab, its title, sentence and count, its place in the address. Its empty state is D475's own
    # wording (E36b): with nothing kept it says why (an output is kept when its workflow's checks pass, in runs of this version on), and a search or a
    # filter that matches nothing says that instead; D472's shelf said "Nothing yet" and "Nothing to show."
    Edit("E36a", 'arts: [], rts: [], types: [], sel: {art: "", sec: "", rt: ""}', 'arts: [], outs: [], rts: [], types: [], sel: {art: "", sec: "", rt: "", out: ""}', 1),
    Edit("E36b", 'function renderCatBody(){      // the list and the details pane of the chosen shelf', '// Shelf 3 (D472): every workflow output whose checks passed, from every team (library_artifacts of /api/catalog)\nconst wfoRows = () => (CAT.outs || []).filter(o => !(CAT.hideMock && (o.latest || {}).mock === true)).filter(o => catMatch(o.name, o.product, o.file, (o.latest || {}).team, (o.latest || {}).workflow_name, (o.latest || {}).stage));\nconst wfoCur = rows => { rows = rows || wfoRows(); return rows.find(o => o.slug === CAT.sel.out) || rows[0] || null; };\nfunction renderWfoRows(){\n  const rows = wfoRows(); if (!rows.length) return (CAT.outs || []).length ? \'<p class="empty">Nothing matches your search or filter.</p>\' : \'<p class="empty">Nothing is kept here yet.</p>\';\n  const cur = wfoCur(rows);\n  return rows.map(o => { const l = o.latest || {}; return catRow("out|" + o.slug, esc(o.name), `${esc(o.product)} · ${esc(l.team || "")} · ${esc(l.workflow || "")} ${esc(l.workflow_name || "")}`, `<span class="mappill">v${esc(l.version || 1)}</span>`, o === cur, ""); }).join("");\n}\nfunction wfoPane(o){\n  if (!o) return (CAT.outs || []).length ? \'<p class="empty">Nothing matches your search or filter.</p>\' : \'<p class="empty" data-shelfempty="outputs">No workflow output is kept here yet. An output is added when its workflow\u2019s checks pass, in a run started with this version of the app or a later one. Work from earlier runs is on the Artifacts shelf.</p>\';\n  const l = o.latest || {};\n  return `<h2 data-shelftitle="1">${esc(o.name)} <span class="empty">${esc(o.product)}</span></h2>`\n    + `<div class="aby">${esc(l.team || "")} · ${esc(l.run || "")} · ${esc(l.workflow || "")} ${esc(l.workflow_name || "")} · stage ${esc(l.stage || "")} · zone ${esc(l.zone || "")} · ${plural((o.versions || []).length, "version")}</div>`\n    + (typeof o.text === "string" ? `<pre class="outtext" data-outtext="1">${esc(o.text)}</pre>` : \'<p class="empty">This version is kept as a record only (too large or not text).</p>\');\n}\nfunction renderCatBody(){      // the list and the details pane of the chosen shelf', 1),
    Edit("E36c", '  if (CAT.view === "artifacts"){ const cur = shelfCurArt();', '  if (CAT.view === "outputs"){ const cur = wfoCur();\n    return `<div class="agwrap" data-agroup="catalog" data-shelf="outputs"><div class="aglist" aria-label="Workflow outputs">${renderWfoRows()}</div><div class="agpane" data-apane="${esc(cur ? cur.slug : "")}">${wfoPane(cur)}</div></div>`; }\n  if (CAT.view === "artifacts"){ const cur = shelfCurArt();', 1),
    Edit("E36d", 'aria-selected="${CAT.view === "templates"}">Artifact template', 'aria-selected="${CAT.view === "templates"}">Artifact templates</button> <button type="button" role="tab" data-catview="outputs" aria-selected="${CAT.view === "outputs"}">Workflow output', 1),
    Edit("E36e", '"Artifacts" : "Artifact templates";', '"Artifacts" : CAT.view === "outputs" ? "Workflow outputs" : "Artifact templates";', 1),
    Edit("E36f", '"Finished work from the projects saved on this computer" : "Starting points', '"Finished work from the projects saved on this computer" : CAT.view === "outputs" ? "Every workflow output that passed its checks, from every team" : "Starting points', 1),
    Edit("E36g", 'plural((CAT.arts || []).length, "artifact") : `${plural((CAT.rts', 'plural((CAT.arts || []).length, "artifact") : CAT.view === "outputs" ? plural((CAT.outs || []).length, "output") : `${plural((CAT.rts', 1),
    Edit("E36h", '    if (CAT.view === "artifacts"){ const a = shelfCurArt(); if (a && CAT.sel.art) q.set("open", a.id); }', '    if (CAT.view === "artifacts"){ const a = shelfCurArt(); if (a && CAT.sel.art) q.set("open", a.id); }\n    else if (CAT.view === "outputs"){ const o = wfoCur(); if (o && CAT.sel.out) q.set("open", o.slug); }', 1),
    Edit("E36i", 'CAT.arts = d.artifacts || []; CAT.rts = sh.run_templates || [];', 'CAT.arts = d.artifacts || []; CAT.outs = d.library_artifacts || []; CAT.rts = sh.run_templates || [];', 1),
    Edit("E36j", 'templates: "templates", artifact: "templates"}[q.get("view")]', 'templates: "templates", artifact: "templates", outputs: "outputs"}[q.get("view")]', 1),
    # E37 (D475, library bug 16): on the Artifacts shelf the badge says how the artifact's run ended (done, done with open items, stopped, crashed, not recorded), from the
    # row's own `status`; it said "live" for every run that was not a practice run, a stopped or crashed one too. A practice run keeps "mock".
    Edit("E37a", 'const libBadge = m => m === true ?', 'const artBadge = a => (a || {}).mock === true ? libBadge(true) : (st => st === "done" ? \'<span class="libbadge live">done</span>\' : `<span class="libbadge">${esc(st.replace(/_/g, " "))}</span>`)(String((a || {}).status || "not recorded"));      // E37 (D475): how the artifact\'s run ended; a practice run keeps "mock"\nconst libBadge = m => m === true ?', 1),
    Edit("E37b", 'libBadge(a.mock), a === cur, a.highlight ? "run" : "")', 'artBadge(a), a === cur, a.highlight ? "run" : "")', 1),
    Edit("E37c", '${esc(cur.date)} ${libBadge(cur.mock)}</div>', '${esc(cur.date)} ${artBadge(cur)}</div>', 1),
    Edit("E37d", 'shelfRow("Live or mock", libBadge(s.mock)) + shelfRow("File"', 'shelfRow("Run ended", artBadge(s)) + shelfRow("File"', 1),
    # E38 (D475, library bug 17): "Start from this" in the header of an artifact on the Artifacts shelf, only when its run ended done or done with open items.
    # The click is Sutra's (start_from.js, wired by library_ext.js): it asks "What should change?" and posts /api/tasks with `follows`.
    Edit("E38a", 'const shelfCurArt = rows => {', 'const startFromBtn = a => a && ["done", "done_with_open_items"].includes(a.status) && /^j2-[A-Za-z0-9_-]{1,120}$/.test(a.run || "") ? `<div class="sfrow"><button type="button" class="ghost" data-act="start-from" data-sfrun="${esc(a.run)}">Start from this</button></div>` : "";      // E38 (D475): only a run that finished can be continued; start_from.js asks what should change\nconst shelfCurArt = rows => {', 1),
    Edit("E38b", '${shelfView("artifact", cur.id)}', '${startFromBtn(cur)}${shelfView("artifact", cur.id)}', 1),
    # E39 (D475, library bug 4): with run templates off for the team, "Use this template" and "Use selected workflows" are drawn disabled and the note under them
    # says so in plain words with the name of the switch; the brief box's line named a developer's setting (J2_RUN_TEMPLATES=1) and now names the same switch.
    Edit("E39a", '`<div class="rtuse"><a class="ghost rtmain" data-rtuse="all" href="${esc(rtHref(t.id, "all"))}">Use this template</a>`', '`<div class="rtuse">${t.enabled === false ? `<a class="ghost rtmain" data-rtuse="all" role="link" aria-disabled="true">Use this template</a>` : `<a class="ghost rtmain" data-rtuse="all" href="${esc(rtHref(t.id, "all"))}">Use this template</a>`}`', 1),
    Edit("E39b", '(want.length ? `<a class="ghost" data-rtuse="sel" href=', '(t.enabled !== false && want.length ? `<a class="ghost" data-rtuse="sel" href=', 1),
    Edit("E39c", '<small>Run templates are off on this server (J2_RUN_TEMPLATES=1 turns them on), so this brief would run without the template.</small>', '<small>Run templates are off for this team, so this brief would run without the template. Turn on “Start from a run template” in Settings.</small>', 1),
    Edit("E39d", 'const note = !want.length ? "Use the whole template, or tick only', 'const note = t.enabled === false ? "Run templates are off for this team. Turn on “Start from a run template” in Settings to use one." : !want.length ? "Use the whole template, or tick only', 1),
    # E40 (D475, library bug 6): an Artifacts shelf with nothing on it says why and what to do next (no finished work yet; start a project on the team's page);
    # it said only "Nothing to show." A search or a filter that matches nothing says that instead.
    Edit("E40a", 'const pane = !cur ? \'<p class="empty">Nothing to show.</p>\' : `<h2 data-shelftitle="1">${esc(cur.label)}', 'const pane = !cur ? ((CAT.arts || []).length ? \'<p class="empty">Nothing matches your search or filter.</p>\' : `<p class="empty" data-shelfempty="1">No finished work yet. When a project finishes, what it made is kept on this shelf. <a href="${SutraCtx.pagePath}">Start one on the team’s page</a>.</p>`) : `<h2 data-shelftitle="1">${esc(cur.label)}', 1),
    Edit("E40b", 'if (!rows.length) return \'<p class="empty">Nothing matches. This shelf shows the finished work saved on this computer.</p>\';', 'if (!rows.length) return (CAT.arts || []).length ? \'<p class="empty">Nothing matches. This shelf shows the finished work saved on this computer.</p>\' : \'<p class="empty">No finished work yet.</p>\';', 1),
    # E41 (D475, library bug 10): the library page shows no run and no Run settings, so it no longer asks /api/timing when it loads; the engine answered
    # 404 (no timing without a run) and every load logged an error in the console. A team's page asks as before, and again each time Run settings opens.
    Edit("E41", '  $("timing").innerHTML = timingHtml(t); }\nloadTiming();', '  $("timing").innerHTML = timingHtml(t); }\nif (!CAT.on) loadTiming();      // E41 (D475): the library page shows no run, so it asks for no run’s timing', 1),
    # E42 (D475, library bug 15): each file of a folder artifact on the Artifacts shelf is a button; library_ext.js opens it in the detail pane with the viewer of the
    # run page's Files tab (result_view.js). A program's row says "Program, N files" (it said "0 sections": a program has files, not sections); `is_program` is on
    # the row, set by views.catalog from the form's own data (D500: the program's recorded facts are asked for when its detail opens).
    Edit("E42a", '<li data-shelffilepath="${esc(f.path)}"><span class="code">${esc(f.path)}</span>', '<li data-shelffilepath="${esc(f.path)}"><button type="button" class="linkbtn mono" data-shelffile="${esc(f.path)}">${esc(f.path)}</button>', 1),
    Edit("E42b", '${esc(a.run)} · ${plural((a.sections || []).length, "section")}`', '${esc(a.run)} · ${a.is_program && a.listing ? "Program, " + plural((a.listing.files || []).length, "file") : plural((a.sections || []).length, "section")}`', 1),
    # E43 (D501, the central library): a place in the tools row above the shelves for the Shared layer's line (when it last synced, how many items it took, a
    # Sync button). The page only makes the place; shared_library.js fills it from /api/shared-library and leaves it hidden when no shared library is set.
    Edit("E43", ' produced or used</span>` : ""}</div><div id="catbody"></div>`;', ' produced or used</span>` : ""}<span class="sharedlib" id="sharedlib" data-sharedlib="1" hidden></span></div><div id="catbody"></div>`;', 1),
    # E44 (D501, the central library): a Share button on a library item: a business's section template (its row), a run template and a folder a run built (the
    # Artifacts shelf, a program only: is_program, D500). The page only draws the buttons, hidden; shared_library.js shows them once a shared library is set, asks the app what a share would send
    # (the cleaning check runs first) and, on the owner's yes, has the app open the pull request.
    Edit("E44a", ' ${v.generic ? "" : libBadge(v.mock)} ${shelfMark(v.highlight)}`', ' ${v.generic ? "" : libBadge(v.mock)} ${shelfMark(v.highlight)}${v.generic ? "" : ` <button type="button" class="ghost" data-share="template" data-sharekey="${esc(v.key)}" hidden>Share</button>`}`', 1),
    Edit("E44b", '</h2><div class="aby">A whole project you can start again for a new business.', '</h2><button type="button" class="ghost" data-share="run-template" data-sharekey="${esc(rt.id)}" hidden>Share</button><div class="aby">A whole project you can start again for a new business.', 1),
    Edit("E44c", '${shelfMark(cur.highlight ? "run" : "")}</h2><div class="aby">${esc(cur.run)} · ', '${shelfMark(cur.highlight ? "run" : "")}</h2>${cur.is_program && cur.listing ? `<button type="button" class="ghost" data-share="program" data-sharerun="${esc(cur.run)}" data-sharetype="${esc(cur.type)}" hidden>Share</button>` : ""}<div class="aby">${esc(cur.run)} · ', 1),
    # E45 (D501, the central library): a section template or a run template that came from the shared library says so and who made it (`shared` on its row,
    # added by views.catalog from this computer's record of what it took). The page's own badge; a row of this computer's own is drawn as before.
    Edit("E45a", '<b>${esc(v.name)}</b>${v.generic ? "" : " v" + esc(v.version)}</button> `', '<b>${esc(v.name)}</b>${v.generic ? "" : " v" + esc(v.version)}</button> ${v.shared ? `<span class="libbadge" data-sharedmark="1">shared</span> <span class="empty">by ${esc(v.shared.author)}</span> ` : ""}`', 1),
    Edit("E45b", '<h2 data-rtname="1">${esc(rt.name)} ${shelfMark(rt.highlight)}', '<h2 data-rtname="1">${esc(rt.name)} ${shelfMark(rt.highlight)}${rt.shared ? ` <span class="libbadge" data-sharedmark="1">shared</span> <span class="empty">by ${esc(rt.shared.author)}</span>` : ""}', 1),
)

# The harnesses. Their command lines and JSON output do not change (docs/design/ui.md section 5, "The two harnesses").
_CTX_LOAD = _lines(
    'const ctxfile = require("path").join(__dirname, "..", "static", "js", "sutra_ctx.js");'
    "      // the page's first script (SutraCtx), run in the stub as the browser runs it, before the page script",
    'vm.runInContext(fs.readFileSync(ctxfile, "utf8"), ctx);',
    "",
)
_RUN_PAGE = "vm.runInContext(scripts[scripts.length - 1][1], ctx);"
RENDER_EDITS: tuple[Edit, ...] = (
    Edit("H1", _RUN_PAGE + "\n", _CTX_LOAD + _RUN_PAGE + "\n", 1),
    Edit("H2", 'require("path").join(__dirname, "vendor", "d3.min.js")',
         'require("path").join(__dirname, "..", "static", "vendor", "d3.min.js")', 1),
    Edit("H3", r'/<script src="vendor\/d3\.min\.js"><\/script>/', r'/<script src="\/ui\/vendor\/d3\.min\.js"><\/script>/', 1),
)
LAYOUT_EDITS: tuple[Edit, ...] = (Edit("H1", _RUN_PAGE + "\n", _CTX_LOAD + _RUN_PAGE + "\n", 1),)


# ----------------------------------------------------------------------------------------------------------------------
# The port
# ----------------------------------------------------------------------------------------------------------------------
def apply_edits(text: str, edits: tuple[Edit, ...], what: str) -> str:
    """Apply `edits` in order. Every edit's count is checked against the original text first, so one error names all of them."""
    wrong = [(edit, edit.found(text)) for edit in edits if edit.found(text) != edit.count]
    if wrong:
        lines = [f"  {edit.id}: expected {edit.count} match{'es' if edit.count != 1 else ''}, found {got}" for edit, got in wrong]
        raise DriftError(f"J2's {what} no longer matches the port:\n" + "\n".join(lines))
    for edit in edits:
        text = edit.apply(text)
    return text


def port_page(page: str) -> tuple[str, str]:
    """(the ported page, j2.css) for J2's page text. j2.css is the inner text of the `<style>` block that E1 removes."""
    ported = apply_edits(page, PAGE_EDITS, J2_PAGE)       # E1 matched exactly once, so the block is there
    return ported, STYLE_BLOCK.search(page).group("css")


def read_j2(j2: Path) -> dict[str, bytes]:
    missing = [name for name in J2_FILES if not (j2 / name).is_file()]
    if missing:
        raise PortError(f"{j2} is not an extraction of prototypes/j2: missing {', '.join(missing)}")
    return {name: (j2 / name).read_bytes() for name in J2_FILES}


def build(j2: Path) -> dict[str, bytes]:
    """Every output file, as {path relative to sutra_app/ui: bytes}. Reads J2, writes nothing."""
    source = read_j2(j2)

    def text(name: str) -> str:
        return source[name].decode("utf-8")

    page, css = port_page(text(J2_PAGE))
    outputs = {
        "pages/j2_ui.html": page,
        "pages/j2_ui_render.js": apply_edits(text(J2_RENDER), RENDER_EDITS, J2_RENDER),
        "pages/j2_graph_layout.js": apply_edits(text(J2_LAYOUT), LAYOUT_EDITS, J2_LAYOUT),
        "static/css/j2.css": css,
    }
    files = {path: body.encode("utf-8") for path, body in outputs.items()}
    files.update({f"static/vendor/{name}": source[f"vendor/{name}"] for name in J2_VENDOR})
    return files


def write_files(root: Path, files: dict[str, bytes]) -> None:
    for path, data in files.items():
        target = root / UI_DIR / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)


def differences(root: Path, files: dict[str, bytes]) -> list[str]:
    """The files that are missing or differ from a fresh port, one line each."""
    problems = []
    for path, data in sorted(files.items()):
        target = root / UI_DIR / path
        if not target.is_file():
            problems.append(f"missing: {(UI_DIR / path).as_posix()}")
        elif target.read_bytes() != data:
            problems.append(f"differs: {(UI_DIR / path).as_posix()}")
    return problems


def j2_commit(j2: Path, commit: str | None = None) -> str:
    """The commit the extraction was taken from, short. `commit` (the --commit flag) wins: a `git archive` folder is not a repository, and one
    that sits inside another repository would answer with that repository's HEAD. Without the flag: `git rev-parse` of the folder, or
    'unknown' when git or a repository is missing. Read-only (`git rev-parse` writes nothing)."""
    if commit:
        return commit.strip()[:7]
    try:
        done = subprocess.run(["git", "-C", str(j2), "rev-parse", "--short=7", "HEAD"],
                              capture_output=True, text=True, timeout=30, check=True)
    except (OSError, subprocess.SubprocessError):       # no git, not a repository, or a hung git
        return "unknown"
    return done.stdout.strip()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Port J2's department page to the app (UI-2; sync 4, D137).")
    parser.add_argument("--j2", type=Path, help="an extraction of prototypes/j2 of this repository (read only)")
    parser.add_argument("--commit", help="the commit the extraction was taken from (a git archive folder cannot tell)")
    parser.add_argument("--root", type=Path, default=REPO, help="the repository to write into (default: the one this script is in)")
    parser.add_argument("--check", action="store_true", help="write nothing; exit 1 when the files differ from a fresh port")
    parser.add_argument("--e13-json", action="store_true", help="print the E13 wording pairs as JSON and exit")
    args = parser.parse_args(argv)
    if args.e13_json:
        print(json.dumps([list(pair) for pair in E13_WORDS]))
        return 0
    if args.j2 is None:
        parser.error("--j2 is required")
    try:
        files = build(args.j2)
    except DriftError as error:
        print(f"DRIFT: {error}\nNo file was written. Update the edit table in scripts/port_j2_ui.py, then port again.", file=sys.stderr)
        return 1
    except PortError as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    commit = j2_commit(args.j2, args.commit)
    if args.check:
        problems = differences(args.root, files)
        if problems:
            print(f"The committed files differ from a fresh port of J2 {commit}:\n  " + "\n  ".join(problems), file=sys.stderr)
            return 1
        print(f"ok: the {len(PAGE_EDITS)} anchors of the page edits match their counts, and the {len(files)} committed files equal a fresh port of J2 {commit}")
        return 0
    write_files(args.root, files)
    print(f"ported J2 {commit}: wrote {len(files)} files under {UI_DIR}")
    for path, data in sorted(files.items()):
        print(f"  {path} ({len(data):,} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
