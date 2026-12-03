"""UI-2: the port of J2's department page (docs/design/ui.md section 5, S3-web-10, docs/design/j2-sync-4.md part 4 and its studio addendum: D137, D138, D139, D141).

Three groups, none of them needs a browser or the J2 source:
  1. the committed files (sutra_app/ui/pages/j2_ui.html, static/css/j2.css, static/vendor/*, the two harness copies, and the frozen
     static/css/j2-shell.css that Home and the console keep): edit by edit (the 105 page edits) against a table written out here, and
     the invariants the design lists;
  2. scripts/port_j2_ui.py on a miniature J2 built below: the same table holds for what the script produces, J2 drift stops the
     port, `--check`, `--commit`, J2 is never written, two ports give the same bytes;
  3. opt in with SUTRA_J2_CHECKOUT=<an extraction of prototypes/j2 of this repository>: a fresh port of it equals the committed files
     (the acceptance command does the same: scripts/py scripts/port_j2_ui.py --j2 <that folder> --commit <its commit> --check).
The table is a second, independent statement of the edits: a typo in the script's own table cannot also be a typo here.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import shutil
import stat
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
UI = ROOT / "sutra_app" / "ui"
SCRIPT = ROOT / "scripts" / "port_j2_ui.py"

_spec = importlib.util.spec_from_file_location("port_j2_ui", SCRIPT)
port = importlib.util.module_from_spec(_spec)
sys.modules["port_j2_ui"] = port
_spec.loader.exec_module(port)

SANDBOX = "allow-scripts allow-forms allow-popups"
MODULES = ["avatars", "sutra_events", "graph_layout", "chart_marks", "graph_render", "graph_view", "orgchart_view", "fnode_view",
           "chat_view", "node_panel", "function_chat", "output_pick", "budget_chip", "chat_search", "attach_bar", "start_files", "project_context_view", "result_view", "dept_ext"]
# The 34 exact data routes under /api/ of J2's server (sutra_ctx.js J2_EXACT has them and /view, the studio's output page), written out again
# here. The page calls 33 of them: /api/output is posted by output_pick.js, not by the page (and /view is a frame's address, not a fetch).
J2_API = ["state", "runs", "runlist", "changes", "call", "preview", "docs", "map", "plan", "plan-map", "library", "catalog", "run-templates", "run-template",
          "artifacts", "artifacts/tree", "artifacts/groups", "artifact", "agent", "activity", "record", "code", "story", "board", "audits", "refs",
          "timing", "say", "ask", "output", "settings", "reset", "playbooks/clear", "lessons/clear"]
NOT_FETCHED = {"output"}
# J2 routes the studio page fetches that the vendored engine does not serve yet (sutra_ctx.js NOT_IN_ENGINE_YET). Empty: the engine serves
# Run settings' timing (sync 5) and one run template (sync 6), which the studio pin (b2d70b5) asks.
NOT_IN_ENGINE_YET: set[str] = set()
EXTERNAL_REF = re.compile(r"""(?:src|href|action|poster|data-src)\s*=\s*["']\s*(?:https?:)?//""", re.IGNORECASE)
INLINE_SCRIPT = re.compile(r"<script>(.*?)</script>", re.DOTALL)
# D138: Home and the console keep the style sheet of the previous sync, frozen. The whole file (one comment line of its own, then the old
# sheet's bytes) and the old sheet alone (everything after the first line) are pinned, so neither can move by accident.
SHELL_SHA256 = "0ed39b658bade4a2f4e34a96beb933aaa48a30d92f9ffd67ebd8c4ccf8ef6e75"
PREVIOUS_J2_CSS_SHA256 = "fb49d7c823393ecb902056cb788f4cd618fe47acb32ad39cd1067c16c8445c03"


def read(path: Path) -> str:
    return path.read_bytes().decode("utf-8")


PAGE = read(UI / "pages" / "j2_ui.html")


# ----------------------------------------------------------------------------------------------------------------------
# The table: per edit, what the ported page holds (fragment, how many times) and what it no longer holds.
# A fragment sometimes spans a neighbouring line: that pins where the new text was put.
# ----------------------------------------------------------------------------------------------------------------------
EDIT_IDS = ["E1", "E2a", "E2b", "E2c", "E3", "E4", "E5", "E6a", "E6b", "E7", "E8", "E9", "E9b", "E10", "E11", "E12", "E13a", "E13b", "E13c", "E13d",
            "E19", "E20a", "E20b", "E20c", "E20d", "E20e", "E20f1", "E20f2", "E20g", "E20h", "E20i", "E21", "E22", "E23",
            "E24a", "E24b", "E24c", "E24d", "E24e", "E24f", "E25a", "E25b", "E25c", "E25d", "E26a", "E26b", "E26c", "E27a", "E27b", "E27c", "E27d", "E27e",
            "E30a", "E30b", "E30c", "E30d", "E31", "E32a", "E32b", "E32c", "E32d", "E32e", "E32f", "E34a", "E34b",
            "E35a", "E35b", "E35c", "E35d", "E35e", "E35f", "E35g", "E35h", "E35i",
            "E36a", "E36b", "E36c", "E36d", "E36e", "E36f", "E36g", "E36h", "E36i", "E36j",
            "E37a", "E37b", "E37c", "E37d",
            "E38a", "E38b",
            "E39a", "E39b", "E39c", "E39d",
            "E40a", "E40b",
            "E41",
            "E42a", "E42b",
            "E43",
            "E44a", "E44b", "E44c",
            "E45a", "E45b"]
COUNTS = {edit: 1 for edit in EDIT_IDS} | {"E13b": 3, "E20d": 2, "E20i": 2, "E27d": 2}
E1_HEAD = ('<link rel="stylesheet" href="/ui/css/j2.css">\n'
           '<link rel="stylesheet" href="/ui/css/sutra-graph.css"><link rel="stylesheet" href="/ui/css/sutra-panel.css">\n'
           "<!--SUTRA-BOOT-->\n"
           '<script src="/ui/js/sutra_ctx.js"></script>\n'
           "<script>/* the viewer's Appearance before the first paint")
E5_STRIP = ('<div id="sview">\n'
            '  <div class="steamstrip"><a href="/" id="to-home-s">← All teams</a><b id="deptchip-s"></b></div>\n'
            '  <section class="sland" id="sland" aria-label="Start">')
E6A_SHOWTAB = ('const full = name === "map" || name === "graph" || name === "orgchart"; document.querySelector("#dview .wbar").hidden = full;'
               ' document.querySelector("#dview .work").classList.toggle("mapfit", full); railReveal(name);')
E6B_PANES = ('"report","rundetails","runsettings","graph","orgchart"].forEach(t => $("pane-"+t).hidden = t !== name);\n'
             "  SutraCtx.tab(name);\n")
RAIL_NAV = '<nav class="rail tabs" id="rail" aria-label="Detailed view sections">\n'
E7_HOME = (RAIL_NAV + '  <div class="railhome">\n'
           '    <a class="ri s-home" href="/" id="to-home" aria-label="All teams, back to Home" data-name="All teams" data-role="back to Home">')
E7_TABS = ['<button type="button" role="tab" class="ri s-graph" data-tab="graph" aria-selected="false"'
           ' aria-label="Workflow graph, the team\'s nodes and their chats"',
           '<button type="button" role="tab" class="ri s-org" data-tab="orgchart" aria-selected="false"'
           ' aria-label="Org chart, every team and how they connect"']
E7_END = '  </div>\n  <div class="rsep" aria-hidden="true"></div>\n  <button type="button" class="ri s-map" data-ri="map"'
E9B_ESC = '!$("detail").open && $("agentdrawer").hidden && !document.body.classList.contains("nodeopen")) chatSet(false);'
E12_TAIL = ("poll();\n</script>\n" + "".join(f'<script src="/ui/js/{name}.js"></script>\n' for name in MODULES) + "</body>\n</html>")
E21_HYDRATE = ("Object.assign(FEED, v); } } catch (e) {}\n"
               "  try { if (window.FunctionChat) await FunctionChat.hydrate(QA, CHATFN, viewRun); } catch (e) {}\n"
               "  paintFeed();")

CASES = {
    "E1": ([(E1_HEAD, 1)], ['<link rel="stylesheet" href="https://fonts.googleapis.com', "<style>\n/* Theme", ":root{color-scheme:dark", "</style>\n<script>/* the viewer",
                            "run-settings.css"]),
    "E2a": ([(f'<iframe id="frame" title="Preview" data-src="/site/latest" sandbox="{SANDBOX}"></iframe>', 1)],
            ['title="Preview" src=']),
    "E2b": ([(f'<iframe id="sframe" title="Your result" sandbox="{SANDBOX}"></iframe>', 1)],
            ['<iframe id="sframe" title="Your result"></iframe>']),
    "E2c": ([(f'<iframe id="sframe2" class="next" title="Your result, next version" tabindex="-1" aria-hidden="true" sandbox="{SANDBOX}"></iframe>', 1)],
            ['aria-hidden="true"></iframe>']),
    "E3": ([('<script src="/ui/vendor/d3.min.js"></script>', 1)], ['<script src="vendor/d3.min.js">']),
    "E4": ([('const runQ = () => (viewRun ? "&run=" + encodeURIComponent(viewRun) : "")'
             ' + (SutraCtx.dept ? "&dept=" + encodeURIComponent(SutraCtx.dept) : "");', 1)],
           ["const runQ = () => viewRun ?"]),
    "E5": ([(E5_STRIP, 1)], ['<div id="sview">\n  <section class="sland"', "stitle", 'class="shome"><a']),
    "E6a": ([(E6A_SHOWTAB, 1)], ['.hidden = name === "map"; document.querySelector("#dview .work")']),
    "E6b": ([(E6B_PANES, 1)], ['"runsettings"].forEach']),
    "E7": ([(E7_HOME, 1), ('    <b class="rdept" id="deptchip"></b>\n', 1), (E7_TABS[0], 1), (E7_TABS[1], 1), (E7_END, 1)],
           ['aria-label="Detailed view sections">\n  <button type="button" class="ri s-map"']),
    "E8": ([('<div class="pane" id="pane-map"></div>\n'
             '    <div class="pane" id="pane-graph" hidden></div><div class="pane" id="pane-orgchart" hidden></div>\n'
             '    <div class="pane" id="pane-style" hidden></div>', 1)],
           ['id="pane-map"></div>\n    <div class="pane" id="pane-style"']),
    "E9": ([('<aside id="agentdrawer" class="agentdrawer" hidden role="dialog" aria-labelledby="adtitle"></aside>\n'
             '<aside id="nodepanel" class="agentdrawer" hidden role="dialog" aria-labelledby="nptitle"></aside>\n'
             '<dialog id="detail">', 1)],
           ['aria-labelledby="adtitle"></aside>\n<dialog']),
    "E9b": ([(E9B_ESC, 1)], ['$("agentdrawer").hidden) chatSet(false);']),
    "E10": ([('return `j2pos:${SutraCtx.dept}:${(typeof viewRun !== "undefined" && viewRun) || "live"}:${v}`;', 1)],
            ["return `j2pos:${(typeof viewRun"]),
    "E11": ([("async function openAgent(id){\n  if (window.NodePanel && NodePanel.wants(id)) return NodePanel.openFunction(id);\n"
              '  if (MAPPIN){ MAPPIN = ""; paintMap(); }', 1)],
            ["async function openAgent(id){\n  if (MAPPIN)"]),
    "E12": ([(E12_TAIL, 1)], ["poll();\n</script>\n</body>"]),
    "E13a": ([("How the Prioritiser priced the work each cycle", 1)], ["How the Prioritiser ranked"]),
    "E13b": ([("no pricing records", 3)], ["no ranking records"]),
    "E13c": ([("No pricing records in this run", 1)], ["No ranking records"]),
    "E13d": ([("Funded, in registration order; Coordination sets the run order", 1)], ["Funded, in the order it ranked them"]),
    "E19": ([('<div class="slrow"><div class="soutpick" id="soutpick"></div><button type="button" class="screwg" id="slandteam"', 1)],
            ['<div class="slrow"><button', 'id="outsel"', "OUTS", "EFFOUT", "PICKEDOUT"]),
    "E20a": ([("`${SutraCtx.libraryPath}?q=${encodeURIComponent(t.name)}`", 1)], ["`/library?q="]),
    "E20b": ([("const libHref = (art, sec, name, ver) => `${SutraCtx.libraryPath}?open=", 1)], ["`/library?open="]),
    "E20c": ([("const runHref = id => `${SutraCtx.pagePath}?run=${encodeURIComponent(id)}&view=detail&tab=library`;", 1)],
             ["`/?run=${encodeURIComponent(id)}&view=detail"]),
    "E20d": ([("SutraCtx.onLibrary()", 2), ("if (SutraCtx.onLibrary()) return;", 1), ("const CAT = {on: SutraCtx.onLibrary(), ", 1)],
             ['location.pathname === "/library"']),
    "E20e": ([("const back = view => `${SutraCtx.pagePath}?${viewRun", 1)], ["const back = view => `/?${viewRun"]),
    "E20f1": ([('data-catgo="${SutraCtx.libraryPath}?view=artifacts${rq}"', 1)], ['data-catgo="/library?view=artifacts']),
    "E20f2": ([('data-catgo="${SutraCtx.libraryPath}?view=templates${rq}"', 1)], ['data-catgo="/library?view=templates']),
    "E20g": ([('<a class="slq" href="library?view=detail">Template library</a>', 1)], ['href="/library?view=detail"']),
    "E20h": ([('`<a href="${SutraCtx.pagePath}?run=${encodeURIComponent(x.id)}&view=simple">', 1)], ['`<a href="/?run=']),
    "E20i": ([('location.href = SutraCtx.pagePath + "?view=simple"', 2)], ['location.href = "/?view=simple"']),
    # E24 (sync 6, D191): the root-absolute URLs J2 added for the shelves and the run templates (E24c and E24f replace the studio pin's E20j and E20k)
    "E24a": ([("const shelfHref = (view, open, extra) => `${SutraCtx.libraryPath}?view=", 1)], ["const shelfHref = (view, open, extra) => `/library"]),
    "E24b": ([('history.replaceState(history.state, "", SutraCtx.libraryPath + "?" + q.toString()', 1)], ['history.replaceState(history.state, "", "/library?"']),
    "E24c": ([('<a href="${SutraCtx.libraryPath}?view=templates&rt=${encodeURIComponent(u.id)}" data-rtlink="1">', 1)],
             ['<a href="/library?view=templates&rt=']),
    "E24d": ([("`${SutraCtx.libraryPath}?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}\">${esc(s.made_by.run)}</a>` : nr", 1)],
             ["`/library?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}\">${esc(s.made_by.run)}</a>` : nr"]),
    "E24e": ([("`${SutraCtx.libraryPath}?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}\">${esc(s.made_by.run)}</a> ${esc(s.made_by.workflow", 1)],
             ["`/library?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}\">${esc(s.made_by.run)}</a> ${esc(s.made_by.workflow"]),
    "E24f": ([("const rtHref = (id, keys) => `${SutraCtx.pagePath}?view=simple&template=", 1)], ["const rtHref = (id, keys) => `/?view=simple"]),
    # E25 (D423): the start page's Budget chip in dollars (API price), sent with the next request only as `usd_budget`
    "E25a": ([('<div class="schips" id="schips"></div><span id="lbudget" style="font-size:13px"></span><button', 1)],
             ['<div class="schips" id="schips"></div><button', "work credits) <input"]),
    "E25b": ([("async function sendText(text, usdBudget){", 1)], ["async function sendText(text){"]),
    "E25c": ([("...(usdBudget ? {usd_budget: usdBudget} : {}), ...(window.StartFiles ? StartFiles.fields() : {})})", 1)], ["body:JSON.stringify(RTNEW.id && !RTNEW.sent ?"]),
    "E25d": ([("const b = LCHIP ? LCHIP.value() : null; $(\"lbox\").value = \"\"; $(\"lsend\").disabled = true; sendText(t, b); if (LCHIP) LCHIP.reset(); });", 1),
              ('SutraCtx.api.get("/api/engine/settings", {dept: SutraCtx.dept})', 1)], ['$("lsend").disabled = true; sendText(t); });', "const lbudget"]),
    # E26 (D420): Stop on the studio's send button while the run is live, after a confirm, through the existing stop ladder
    "E26a": ([('<svg data-icon="send" width="15" height="15"', 1), ('<svg data-icon="stop" width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" style="display:none">', 1)],
             ['<button class="sgo" id="ssend" type="submit" aria-label="Send"><svg width="15"']),
    "E26b": ([('const stop = sStopOn(s); $("sbox").disabled = busy; $("ssend").disabled = busy && !stop; sStopMode(stop);', 1)],
             ['$("sbox").disabled = $("ssend").disabled = busy;']),
    "E26c": ([("if (!confirm(\"Stop this run? What's built so far is kept.\")) return;", 1), ('SutraCtx.api.post("/api/tasks/" + id + "/stop", {})', 1),
              ('$("sform").addEventListener("submit", e => { e.preventDefault(); if ($("ssend").dataset.stop === "1") return sStop();', 1)],
             ['$("sform").addEventListener("submit", e => { e.preventDefault(); const t = $("sbox").value.trim();']),
    # E27 (D423): the raise card takes a typed amount in dollars; the "[adds $Z]" tail is stripped like the credits one
    "E27a": ([('  else h += sRaise(s, kind, live) + `<div class="own"><input aria-label="Your answer"', 1)], ['  else h += `<div class="own">']),
    "E27b": ([("function sRaise(s, kind, live){", 1), ('BudgetChip.raiseHtml(add, "data-raise", !!s.paused.budget_stop)', 1),
              (r"/^(Add|Raise budget by) \$/.test(o)", 1)], []),
    "E27c": ([('return sendText("Add $" + n + " and keep going"); }', 1), ('if (b.dataset.raise !== undefined)', 1)], []),
    "E27d": ([(r"\[adds (?:\d+ (?:units|work credits)|\$[\d,.]+)[^\]]*\]", 2)], [r"\[adds \d+ (?:units|work credits)[^\]]*\]"]),
    "E27e": ([('  if (ok) h += sRaise(s, kind, live) + `<div class="acts">', 1)], ['  if (ok) h += `<div class="acts">']),
    # E30 (D451): files where work starts: the paperclip and the chips of the start box and the follow-up box, and the files of a send carried to the route
    "E30a": ([('<div class="sfiles" id="lfiles"></div>\n        <div class="sbrow"><span id="lattach"></span>', 1)], ['</textarea>\n        <div class="sbrow"><div class="schips"']),
    "E30b": ([('<div class="sfiles" id="sfiles"></div><form class="scbox" id="sform"><span id="sattach"></span><input id="sbox"', 1)], ['<form class="scbox" id="sform"><input id="sbox"']),
    "E30c": ([('  const said = await fetch("/api/say", {method:"POST"', 1)], ['  if (!text) return;\n  await fetch("/api/say"']),
    "E30d": ([("  if (window.StartFiles) StartFiles.answered(said);", 1)], []),
    # E31 (D452): the "Run for real" line says whether it ran automatically; only a row written before D452 says "approved by you"
    "E31": ([('      + ` · ${"approved" in r ? (r.approved ? "approved by you" : "not approved") : r.ran ? "ran automatically" : "did not start"}</span>', 1)],
            ['      + ` · ${r.approved ? "approved by you" : "not approved"}</span>']),
    # E32 (D453): who works now and what, from agent_live.json: the chat line, the Map's chip and its lit boxes
    "E32a": ([("function liveLines(s){", 1), ("RawChat.helpers.personOf(k)", 1), ("name = p ? PEOPLE[p].name : named || MAPLABEL.persona[k] || k;", 1), ("const liveTyping = s => {", 1), ("const mapLive = m => {", 1)], []),
    "E32b": ([("  L.forEach(l => { if (l.p && !t[l.p].ask){ t[l.p].busy = true; t[l.p].line = l.what; } });", 1),
              ("  if (qp){ const m = t[qp.person], b = SV.bat && SV.bat.park", 1), ('line: (s.status === "running" && LIVE.last[k]) || liveSaid(s, k)});', 1)],
             ["Planning the parts", "Deciding what comes first", "Lining up who goes next", "Making sure each part is ready to start", "Talking it through with the team",
              "Keeping things on track", "Checks each part as it finishes", "Free for the next part", "Waiting for the plan", "Nothing for this project", "Hit a problem",
              "Wrapped up", "Ready when you are", "Checked the work", "const sNum =", "const th = s.thinking"]),
    "E32c": ([('    $("typing").innerHTML = liveTyping(s);', 1), ("if (lk !== LIVE.key){ LIVE.key = lk; paintMap(); }", 1)],
             ['s.thinking ? `<b style="color:${col(s.thinking)}">', ': s.status === "running" ? "Working…"']),
    "E32d": ([('  const st = m.status || {}, ns = m.nodes || [];\n  if (CTX && CTX.status === "running" && !CTX.paused){ const L = liveLines(CTX)', 1)], []),
    "E32e": ([('function paintMap(){ paint($("pane-map"), renderMap(mapLive(MAP)));', 1)], []),
    "E32f": ([('<script id="raw_chat-js" src="/ui/js/raw_chat.js"></script>\n<script>\nconst WHO = {user:', 1)], []),
    # E34: an agent @tag is dropped only at the start of a word, so an email address keeps its domain (question cards, the Map)
    "E34a": ([(r'[/(?<![\w.])@[\w-]+[,:]?/g, ""]', 1)], [r'[/@[\w-]+[,:]?/g, ""]']),
    "E34b": ([(r'.replace(/(?<![\w.])@[\w-]+[,:]?\s*/g, "")', 1)], [r'.replace(/@[\w-]+[,:]?\s*/g, "")']),
    # E35 (D467): dollars spent against the limit in the live view; "budget reached" keeps its word
    "E35a": ([("const usdWords = s => ", 1)], []),
    "E35b": ([('pct + "|" + usd;', 1)], ['"|" + pct;']),
    "E35c": ([('parts built` : "", usd].filter(Boolean).join(" · ")}</small>', 1)], ['parts built` : ""}</small>']),
    "E35d": ([('(usdWords(s) ? ` · ${usdWords(s)} (API price)` : prioModel(s)', 1)], []),
    "E35e": ([(r'[/(?<!Raise )\bbudgets?\b(?! reached)/gi, "effort"]', 1)], [r'[/\bbudgets?\b/gi, "effort"]']),
    "E35f": ([('const failed = s => !!s.error || (!s.paused && /^(Crashed|Stopped)/.test(s.outcome || ""));', 1)],
             ['!!s.error || /^(Crashed|Stopped)/']),
    "E35g": ([('(live && s.paused && s.paused.usd ? "Or type an amount, like $5…" : "Or say it in your own words…")', 1)], []),
    "E35h": ([("artMark(r.ran && !r.not_judged ? r.exit === 0 : null)", 1)], ["artMark(r.ran ? r.exit === 0 : null)"]),
    "E35i": ([('${r.not_judged ? esc(` Not judged: ${r.not_judged}.`) : ""}</span></span></li>`)}</div>` : "")\n    + artFiles(x); }', 1)], []),
    # E36 (D475): the workflow-outputs shelf of the library page (D472's, recorded as edits so a fresh port gives the committed page)
    'E36a': ([('arts: [], outs: [], rts: [], types: [], sel: {art: "", sec: "", rt: "", out: ""}', 1)], ['arts: [], rts: [], types: [], sel: {art: "", sec: "", rt: ""}']),
    'E36b': ([('// Shelf 3 (D472): every workflow output whose checks passed, from every team (library_artifacts of /api/catalog)\n', 1), ('function renderWfoRows(){', 1), ('function wfoPane(o){', 1), ('data-shelfempty="outputs">No workflow output is kept here yet. An output is added when its workflow\u2019s checks pass, in a run started with this version of the app or a later one. Work from earlier runs is on the Artifacts shelf.</p>', 1), ('\n}\nfunction renderCatBody(){      // the list and the details pane of the chosen shelf', 1)], []),
    'E36c': ([('  if (CAT.view === "outputs"){ const cur = wfoCur();\n', 1), ('data-agroup="catalog" data-shelf="outputs"><div class="aglist" aria-label="Workflow outputs">', 1)], []),
    'E36d': ([('<button type="button" role="tab" data-catview="outputs" aria-selected="${CAT.view === "outputs"}">', 1)], ['>Artifact templates</button></div>`']),
    'E36e': ([('"Artifacts" : CAT.view === "outputs" ? "Workflow outputs" : "Artifact templates";', 1)], ['"Artifacts" : "Artifact templates";']),
    'E36f': ([('CAT.view === "outputs" ? "Every workflow output that passed its checks, from every team" : "Starting points', 1)], []),
    'E36g': ([('CAT.view === "outputs" ? plural((CAT.outs || []).length, "output") : ', 1)], []),
    'E36h': ([('q.set("open", a.id); }\n    else if (CAT.view === "outputs"){ const o = wfoCur(); if (o && CAT.sel.out) q.set("open", o.slug); }', 1)], []),
    'E36i': ([('CAT.arts = d.artifacts || []; CAT.outs = d.library_artifacts || []; CAT.rts = sh.run_templates || [];', 1)], ['CAT.arts = d.artifacts || []; CAT.rts']),
    'E36j': ([('artifact: "templates", outputs: "outputs"}[q.get("view")]', 1)], ['artifact: "templates"}[q.get("view")]']),
    # E37 (D475, library bug 16): on the Artifacts shelf the badge says how the artifact's run ended (done, done with open items, stopped, crashed, not recorded), from the
    # row's own `status`; it said "live" for every run that was not a practice run, a stopped or crashed one too. A practice run keeps "mock".
    'E37a': ([('const artBadge = a => (a || {}).mock === true ? libBadge(true) : ', 1), ('\nconst libBadge = m => m === true ?', 1)], []),
    'E37b': ([('artBadge(a), a === cur, a.highlight ? "run" : "")', 1)], ['libBadge(a.mock)']),
    'E37c': ([('${esc(cur.date)} ${artBadge(cur)}</div>', 1)], ['libBadge(cur.mock)']),
    'E37d': ([('shelfRow("Run ended", artBadge(s)) + shelfRow("File"', 1)], ['shelfRow("Live or mock", libBadge(s.mock)) + shelfRow("File"']),
    # E38 (D475, library bug 17): "Start from this" in the header of an artifact on the Artifacts shelf, only when its run ended done or done with open items.
    # The click is Sutra's (start_from.js, wired by library_ext.js): it asks "What should change?" and posts /api/tasks with `follows`.
    'E38a': ([('const startFromBtn = a => a && ["done", "done_with_open_items"].includes(a.status) && ', 1), ('data-act="start-from" data-sfrun="${esc(a.run)}">Start from this</button></div>` : "";', 1), ('\nconst shelfCurArt = rows => {', 1)], []),
    'E38b': ([('${startFromBtn(cur)}${shelfView("artifact", cur.id)}', 1)], []),
    # E39 (D475, library bug 4): with run templates off for the team, "Use this template" and "Use selected workflows" are drawn disabled and the note under them
    # says so in plain words with the name of the switch; the brief box's line named a developer's setting (J2_RUN_TEMPLATES=1) and now names the same switch.
    'E39a': ([('`<div class="rtuse">${t.enabled === false ? `<a class="ghost rtmain" data-rtuse="all" role="link" aria-disabled="true">Use this template</a>` : ', 1)], []),
    'E39b': ([('(t.enabled !== false && want.length ? `<a class="ghost" data-rtuse="sel" href=', 1)], ['+ (want.length ? `<a class="ghost" data-rtuse="sel" href=']),
    'E39c': ([('<small>Run templates are off for this team, so this brief would run without the template. Turn on “Start from a run template” in Settings.</small>', 1)], ['J2_RUN_TEMPLATES=1 turns them on']),
    'E39d': ([('const note = t.enabled === false ? "Run templates are off for this team. Turn on “Start from a run template” in Settings to use one." : !want.length ? ', 1)], []),
    # E40 (D475, library bug 6): an Artifacts shelf with nothing on it says why and what to do next (no finished work yet; start a project on the team's page);
    # it said only "Nothing to show." A search or a filter that matches nothing says that instead.
    'E40a': ([('data-shelfempty="1">No finished work yet. When a project finishes, what it made is kept on this shelf. <a href="${SutraCtx.pagePath}">Start one on the team’s page</a>.</p>', 1), ('(CAT.arts || []).length ? \'<p class="empty">Nothing matches your search or filter.</p>\' : `<p class="empty" data-shelfempty="1">', 1)], ['const pane = !cur ? \'<p class="empty">Nothing to show.</p>\' : `<h2 data-shelftitle']),
    'E40b': ([('(CAT.arts || []).length ? \'<p class="empty">Nothing matches. This shelf shows the finished work saved on this computer.</p>\' : \'<p class="empty">No finished work yet.</p>\';', 1)], []),
    # E41 (D475, library bug 10): the library page shows no run and no Run settings, so it no longer asks /api/timing when it loads; the engine answered
    # 404 (no timing without a run) and every load logged an error in the console. A team's page asks as before, and again each time Run settings opens.
    'E41': ([('timingHtml(t); }\nif (!CAT.on) loadTiming();', 1)], ['timingHtml(t); }\nloadTiming();']),
    # E42 (D475, library bug 15): each file of a folder artifact on the Artifacts shelf is a button; library_ext.js opens it in the detail pane with the viewer of the
    # run page's Files tab (result_view.js). A program's row says "Program, N files" (it said "0 sections": a program has files, not sections); `is_program` is on
    # the row, set by views.catalog from the form's own data (D500: the program's recorded facts are asked for when its detail opens).
    'E42a': ([('<li data-shelffilepath="${esc(f.path)}"><button type="button" class="linkbtn mono" data-shelffile="${esc(f.path)}">${esc(f.path)}</button>', 1)], ['<span class="code">${esc(f.path)}</span><span class="empty">${esc(f.bytes)} bytes</span>']),
    'E42b': ([('a.is_program && a.listing ? "Program, " + plural((a.listing.files || []).length, "file") : plural((a.sections || []).length, "section")', 1)], []),
    # E43 (D501, the central library): the tools row above the shelves has a place for the Shared layer's line; shared_library.js fills it, and it is hidden until then
    'E43': ([('produced or used</span>` : ""}<span class="sharedlib" id="sharedlib" data-sharedlib="1" hidden></span></div><div id="catbody"></div>`;', 1)], ['produced or used</span>` : ""}</div><div id="catbody"></div>`;']),
    # E44 (D501, the central library): a hidden Share button on a business's section template, a run template and a folder a run built; shared_library.js shows and wires them
    'E44a': ([('${shelfMark(v.highlight)}${v.generic ? "" : ` <button type="button" class="ghost" data-share="template" data-sharekey="${esc(v.key)}" hidden>Share</button>`}`', 1)], []),
    'E44b': ([('</h2><button type="button" class="ghost" data-share="run-template" data-sharekey="${esc(rt.id)}" hidden>Share</button><div class="aby">A whole project you can start again', 1)], ['</h2><div class="aby">A whole project you can start again']),
    'E44c': ([('</h2>${cur.is_program && cur.listing ? `<button type="button" class="ghost" data-share="program" data-sharerun="${esc(cur.run)}" data-sharetype="${esc(cur.type)}" hidden>Share</button>` : ""}<div class="aby">${esc(cur.run)} · ', 1)], ['${shelfMark(cur.highlight ? "run" : "")}</h2><div class="aby">${esc(cur.run)} · ']),
    # E45 (D501, the central library): a row that came from the shared library says "shared" and who made it
    'E45a': ([('</button> ${v.shared ? `<span class="libbadge" data-sharedmark="1">shared</span> <span class="empty">by ${esc(v.shared.author)}</span> ` : ""}`', 1)], []),
    'E45b': ([('${shelfMark(rt.highlight)}${rt.shared ? ` <span class="libbadge" data-sharedmark="1">shared</span> <span class="empty">by ${esc(rt.shared.author)}</span>` : ""}', 1)], []),
    "E21": ([(E21_HYDRATE, 1)], ["Object.assign(FEED, v); } } catch (e) {}\n  paintFeed();"]),
    "E22": ([('runsettings: "appearance and saved runs"};', 1)], ["appearance, what to build, saved runs"]),
    "E23": ([("/* no web fonts in the app (UI-D3): the studio's Google Fonts link is not added to a generated document */ }", 1)],
            ["googleapis", "fl.rel = \"stylesheet\""]),
}


def check_case(page: str, case: str) -> None:
    present, gone = CASES[case]
    for fragment, count in present:
        assert page.count(fragment) == count, f"{case}: {fragment[:70]!r} expected {count} time(s), found {page.count(fragment)}"
    for fragment in gone:
        assert fragment not in page, f"{case}: {fragment[:70]!r} is still in the page"


# ======================================================================================================================
# 1. The committed files
# ======================================================================================================================
@pytest.mark.parametrize("case", EDIT_IDS)
def test_edit_is_in_the_committed_page(case):
    check_case(PAGE, case)


def test_every_edit_has_a_case_here_and_the_count_is_the_design_tables():
    assert len(EDIT_IDS) == len(set(EDIT_IDS)) == 105 and sorted(CASES) == sorted(EDIT_IDS)
    assert [COUNTS[f"E13{letter}"] for letter in "abcd"] == [1, 3, 1, 1] and COUNTS["E20d"] == COUNTS["E20i"] == 2
    assert sum(1 for count in COUNTS.values() if count == 1) == 101


def test_the_retired_edits_left_nothing_behind():
    # E29 (D449, deleted in D452): no host question exists, so no Allow / Don't allow buttons
    assert 'kind === "hosts"' not in PAGE and 'data-run="Don\'t allow"' not in PAGE
    # E28 (D434, deleted in D452): no real-run card, so no Run / Don't run buttons and no data-run click
    assert "data-run" not in PAGE and "s.paused.code" not in PAGE
    # E14 to E18 (Run settings: J2's own is native now) and E19a to E19c (the start select, OUTS and /api/output moved to a module)
    for gone in ('id="outsel"', 'id="to-simple"', "What to build", "EFFOUT", "PICKEDOUT", 'id="stitle"', 'id="sotype"',
                 "run-settings.css", "/api/output"):
        assert gone not in PAGE, gone
    assert PAGE.count("/api/engine/settings") == 1 and 'SutraCtx.api.get("/api/engine/settings", {dept: SutraCtx.dept})' in PAGE, \
        "only E25's Budget chip reads the settings now (D423); the retired output select read them too"
    assert 'id="runlist"' in PAGE and 'id="runq"' in PAGE and 'class="rsec"' in PAGE            # J2's own Run settings is there instead
    assert not (UI / "static" / "css" / "run-settings.css").exists()


def test_the_priorities_wording_changed_but_internal_names_did_not():
    assert "ranking" not in PAGE and "it ranked" not in PAGE
    assert "c.ranked" in PAGE and "ranked: ws.filter" in PAGE


def test_exactly_two_attribute_less_inline_scripts_and_the_page_script_is_the_last():
    scripts = INLINE_SCRIPT.findall(PAGE)
    assert len(scripts) == 2
    assert scripts[0].startswith("/* the viewer's Appearance before the first paint")
    assert scripts[1].startswith("\nconst WHO = {") and "function showTab(name)" in scripts[1] and scripts[1].rstrip().endswith("poll();")
    assert PAGE.index('<script src="/ui/vendor/d3.min.js"></script>') < PAGE.index(scripts[1]) < PAGE.index('<script src="/ui/js/sutra_events.js">')
    assert all("<script" not in script for script in scripts[:1])  # the first writes no script tag, so the pattern above cannot be fooled


def test_the_boot_marker_is_in_the_head_before_the_context_script_and_occurs_once():
    head = PAGE[:PAGE.index("</head>")]
    assert PAGE.count("<!--SUTRA-BOOT-->") == 1 and head.count("<!--SUTRA-BOOT-->") == 1
    assert head.index("<!--SUTRA-BOOT-->") < head.index('<script src="/ui/js/sutra_ctx.js"></script>') < head.index("<script>")


def test_the_page_loads_the_modules_of_e12_in_order_and_dept_ext_is_the_last():
    tail = PAGE[PAGE.index(INLINE_SCRIPT.findall(PAGE)[1]):]
    assert re.findall(r'<script src="/ui/js/(\w+)\.js"></script>', tail) == MODULES
    assert MODULES.index("function_chat") < MODULES.index("output_pick") < MODULES.index("dept_ext") == len(MODULES) - 1


def test_every_module_the_page_loads_is_in_the_static_folder():
    # function_chat.js and output_pick.js come from the modules lane (E2): this test is red on this lane alone and green once it is merged
    missing = [name for name in MODULES if not (UI / "static" / "js" / f"{name}.js").is_file()]
    assert missing == [], f"the page loads modules that are not in sutra_app/ui/static/js: {missing}"


def test_no_external_url_in_the_markup_and_no_cdn():
    assert not EXTERNAL_REF.search(PAGE)                              # E1 took J2's font link, E23 the studio's own (it added Google Fonts to a readable frame)
    assert "googleapis" not in PAGE
    assert not re.search(r"url\(\s*[\"']?\s*(?:https?:)?//", PAGE)
    head = PAGE[:PAGE.index("</head>")]
    assert re.findall(r'<link [^>]*>', head) == [re.search(r'<link rel="icon"[^>]*>', head).group(0), '<link rel="stylesheet" href="/ui/css/j2.css">',
                                                  '<link rel="stylesheet" href="/ui/css/sutra-graph.css">', '<link rel="stylesheet" href="/ui/css/sutra-panel.css">']


def test_every_link_of_the_markup_is_a_hash_a_root_path_a_relative_library_link_or_one_of_the_page_s_own_url_helpers():
    hrefs = re.findall(r'href="([^"]*)"', PAGE)
    own = ("${artUrl(", "${libHref(", "${runHref(", "${href}", "${SutraCtx.pagePath}", "${SutraCtx.libraryPath}",
           "${esc(shelfHref(", "${esc(runHref(", "${esc(rtHref(", "${esc(`${SutraCtx.libraryPath}")      # template expressions over the helpers E4 and E20 made team-aware
    odd = [h for h in hrefs if h != "#" and not h.startswith(("/", "data:image/svg+xml,")) and not h.startswith(own)]
    assert odd == ["library?view=detail"], odd                       # E20g: the start page's static link is relative to the team's page, /d/<id>/
    assert not any(h.startswith("?") for h in hrefs)                  # J2's old relative "?view=" links are gone
    assert hrefs.count("/") == 2                                      # the two ways back to Home (E5, E7); nothing else points at the root
    assert not [h for h in hrefs if h.startswith("/") and h.split("?")[0].rstrip("/") in ("/library", "/view", "/doc")], hrefs


def test_ids_of_the_page_are_unique():
    markup = PAGE[PAGE.index("<body"):PAGE.index('<script src="/ui/vendor/d3.min.js">')]
    ids = re.findall(r'\sid="([^"]+)"', markup)
    assert len(ids) > 100 and sorted({i for i in ids if ids.count(i) > 1}) == []


def test_the_three_generated_page_frames_wait_for_their_src_or_the_page_and_are_sandboxed_without_same_origin():
    tags = {m.group(1): m.group(0) for m in re.finditer(r'<iframe id="(sframe2|sframe|frame)"[^>]*>', PAGE)}
    assert sorted(tags) == ["frame", "sframe", "sframe2"]
    for tag in tags.values():
        assert f'sandbox="{SANDBOX}"' in tag and "allow-same-origin" not in tag
        assert not re.search(r'(?<![-\w])src=', tag)
    assert 'data-src="/site/latest"' in tags["frame"] and "data-src" not in tags["sframe"] and "data-src" not in tags["sframe2"]
    # the studio sets src itself, with a url built by runQ() (which E4 gave the team), into the frame behind the visible one, then swaps their ids
    assert 'function sLoad(url){ SV.want = url; if (SV.loading || SV.cur === url) return; SV.loading = url; $("sframe2").src = url; }' in PAGE
    assert "const tabs = [], q = runQ()," in PAGE and PAGE.count("?x=1${q}") >= 3
    # J2's own frames of the Artifacts pane (srcdoc, no scripts) are not ours: they keep J2's sandbox, which has no allow-scripts
    assert [m.group(0) for m in re.finditer(r'<iframe class="asecview"[^>]*>', PAGE) if "allow-scripts" in m.group(0)] == []


def test_the_rail_strip_is_the_first_thing_in_the_rail_and_outside_the_flyout_pool():
    rail = PAGE[PAGE.index(RAIL_NAV):PAGE.index("</nav>", PAGE.index(RAIL_NAV))]
    strip = rail[:rail.index('<div class="rsep"')]
    assert strip.count('class="ri s-home"') == 1 and strip.count('id="to-home"') == 1 and strip.count('id="deptchip"') == 1
    assert re.findall(r'data-tab="(\w+)"', strip) == ["graph", "orgchart"]
    assert re.findall(r'role="tab"', strip) == ["role=\"tab\""] * 2 and strip.count('aria-selected="false"') == 2
    assert 'href="/"' in strip and strip.count('<span class="rlbl" aria-hidden="true">') == 3          # a hover label each (J2's `.rlbl`)
    assert strip.index("to-home") < strip.index("deptchip") < strip.index('data-tab="graph"') < strip.index('data-tab="orgchart"')
    assert rail.index('class="ri s-map"') > len(strip)                                                   # J2's own items come after
    assert 'data-tab="graph"' not in rail[rail.index('id="railsub"'):] and 'data-tab="orgchart"' not in rail[rail.index('id="railsub"'):]
    assert PAGE.count('data-tab="graph"') == 1 and PAGE.count('data-tab="orgchart"') == 1


def test_the_simple_view_strip_is_above_the_start_page_and_the_output_place_is_in_its_row_of_options():
    sview = PAGE[PAGE.index('<div id="sview">'):PAGE.index('<section class="swork"')]
    assert sview.index('class="steamstrip"') < sview.index('id="sland"') and sview.count('id="to-home-s"') == 1 and sview.count('id="deptchip-s"') == 1
    assert 'class="shome"' not in sview                              # J2's studio has a New project button of that class, with its own rule (E5)
    sland = sview[sview.index('id="sland"'):]
    row = sland[sland.index('<div class="slrow">'):]
    assert sland.index('id="lform"') < sland.index('id="schips"') < sland.index('<div class="slrow">')      # J2's chips are examples inside the form
    assert row.index('id="soutpick"') < row.index('id="slandteam"') < row.index('id="sautoland"') < row.index('id="slanddetail"')
    assert row.count('id="soutpick"') == 1 and PAGE.count('id="soutpick"') == 1
    studio = PAGE[PAGE.index('<section class="swork"'):PAGE.index('<div id="dview">')]
    assert 'id="soutpick"' not in studio and 'class="steamstrip"' not in studio                         # only the start page and the top of the view carry them


def fetch_sites(script: str) -> list[str]:
    """The first argument of every fetch( call of the page script: quote and bracket aware, up to the top-level comma."""
    sites = []
    for match in re.finditer(r"(?<![\w$.])fetch\(", script):
        depth, quote, i = 0, None, match.end()
        while i < len(script):
            c = script[i]
            if quote:
                if c == "\\":
                    i += 2
                    continue
                if c == quote:
                    quote = None
            elif c in "\"'`":
                quote = c
            elif c in "([{":
                depth += 1
            elif c in ")]}":
                if depth == 0:
                    break
                depth -= 1
            elif c == "," and depth == 0:
                break
            i += 1
        sites.append(script[match.end():i])
    return sites


def test_every_fetch_goes_to_a_j2_route_or_through_artUrl_so_the_wrapper_covers_the_whole_page():
    sites = fetch_sites(INLINE_SCRIPT.findall(PAGE)[1])
    assert len(sites) == 45 and sites.count("artUrl(f)") == 1
    routes = set()
    for site in sites:
        if site == "artUrl(f)":
            routes.add("artifact")
            continue
        path = re.match(r"[`\"](/[^?$`\"]*)", site)
        assert path, site
        route = path.group(1)
        assert route.startswith("/api/"), site
        if route == "/api/library/":                                  # one template version: /api/library/<artifact>/<section>/<slug>/v<N>
            continue
        if route[len("/api/"):] in NOT_IN_ENGINE_YET:
            continue
        assert route[len("/api/"):] in J2_API, site
        routes.add(route[len("/api/"):])
    assert routes == set(J2_API) - NOT_FETCHED                       # 34 routes, and never /api/output (output_pick.js posts it)
    assert "const artUrl = f => `/api/artifact?name=${encodeURIComponent(f)}${runQ()}`;" in PAGE


def test_the_page_uses_no_transport_the_fetch_wrapper_could_not_cover_and_none_the_csp_would_have_to_allow():
    for word in ("XMLHttpRequest", "EventSource", "WebSocket", "sendBeacon", "new Worker", "eval(", "new Function", "document.cookie", "blob:"):
        assert word not in PAGE, word
    # the studio has one timer (a function, never a string: nothing for the CSP to allow) and J2's favicon is the one data: URL
    assert PAGE.count("setInterval") == 1 and re.search(r"setInterval\(\(\) =>", PAGE) and not re.search(r"setInterval\([\"'`]", PAGE)
    assert re.findall(r"data:image/[\w+]+,", PAGE) == ["data:image/svg+xml,"] and '<link rel="icon" href="data:image/svg+xml,' in PAGE
    assert PAGE.count("localStorage") == 23 and PAGE.count("navigator.clipboard") == 4


def test_the_style_sheet_is_the_moved_style_block_and_the_page_holds_none_of_it():
    css = read(UI / "static" / "css" / "j2.css")
    assert css.startswith("\n/* Theme: every colour of the page is a token here, a warm dark set (the default)")
    assert css.endswith("}\n") and ":root{color-scheme:dark;" in css and css.count("{") == css.count("}")
    assert "url(" not in css and "@import" not in css and "http" not in css
    assert ":root{color-scheme:dark;" not in PAGE and "/* Theme:" not in PAGE


def sheets_of(page: str) -> list[str]:
    return re.findall(r'<link rel="stylesheet" href="/ui/css/([\w.-]+\.css)"', read(UI / "pages" / page))


def test_the_team_page_takes_the_regenerated_sheet_and_home_and_the_console_keep_the_frozen_one():
    assert sheets_of("j2_ui.html") == ["j2.css", "sutra-graph.css", "sutra-panel.css"]
    assert sheets_of("home.html") == ["j2-shell.css", "sutra-graph.css", "sutra-panel.css", "sutra-shell.css", "sutra-front.css", "avatars.css", "project_rail.css"]       # + the front door
    assert sheets_of("console.html") == ["j2-shell.css", "sutra-panel.css", "sutra-console.css"]
    for page in ("j2_ui.html", "home.html", "console.html"):
        assert all((UI / "static" / "css" / name).is_file() for name in sheets_of(page)), page


def test_j2_shell_css_is_the_previous_sheet_frozen_and_pinned_and_the_port_never_writes_it():
    raw = (UI / "static" / "css" / "j2-shell.css").read_bytes()
    assert hashlib.sha256(raw).hexdigest() == SHELL_SHA256
    first, _, rest = raw.partition(b"\n")
    assert hashlib.sha256(rest).hexdigest() == PREVIOUS_J2_CSS_SHA256            # everything after its own first line is the old j2.css
    assert first.startswith(b"/* j2-shell.css:") and first.endswith(b"*/") and b"D138" in first
    assert b"Sutra-owned" in first and b"Not generated" in first
    assert b"url(" not in raw and b"http" not in raw.replace(first, b"") and b"@import" not in raw
    assert raw != (UI / "static" / "css" / "j2.css").read_bytes() and raw.count(b"\n/* Theme:") == 1


def test_the_vendored_d3_is_the_unchanged_7_9_0_build_with_its_licence_and_readme():
    d3 = (UI / "static" / "vendor" / "d3.min.js").read_bytes()
    assert hashlib.sha256(d3).hexdigest() == "f2094bbf6141b359722c4fe454eb6c4b0f0e42cc10cc7af921fc158fceb86539"
    assert d3.startswith(b"// https://d3js.org v7.9.0")
    assert "Permission to use, copy, modify, and/or distribute this software" in read(UI / "static" / "vendor" / "d3-LICENSE")
    assert read(UI / "static" / "vendor" / "README.md").startswith("d3 7.9.0 (https://d3js.org)")


def test_the_render_harness_copy_runs_sutra_ctx_first_and_reads_d3_from_the_static_folder():
    text = read(UI / "pages" / "j2_ui_render.js")
    ctx_run = 'vm.runInContext(fs.readFileSync(ctxfile, "utf8"), ctx);'
    assert text.count(ctx_run) == 1 and text.count("vm.runInContext(scripts[scripts.length - 1][1], ctx);") == 1
    assert text.index(ctx_run) < text.index("vm.runInContext(scripts[scripts.length - 1][1], ctx);")
    assert 'const ctxfile = require("path").join(__dirname, "..", "static", "js", "sutra_ctx.js");' in text
    assert 'require("path").join(__dirname, "..", "static", "vendor", "d3.min.js")' in text
    assert r'/<script src="\/ui\/vendor\/d3\.min\.js"><\/script>/.test(src)' in text
    assert 'join(__dirname, "vendor"' not in text and r'<script src="vendor\/d3' not in text


def test_the_layout_harness_copy_runs_sutra_ctx_first_and_needs_nothing_else():
    text = read(UI / "pages" / "j2_graph_layout.js")
    page_run = "vm.runInContext(scripts[scripts.length - 1][1], ctx);"
    assert text.count(page_run) == 1 and text.count('vm.runInContext(fs.readFileSync(ctxfile, "utf8"), ctx);') == 1
    assert text.index('vm.runInContext(fs.readFileSync(ctxfile, "utf8"), ctx);') < text.index(page_run)
    assert "d3" not in text


# ======================================================================================================================
# 2. scripts/port_j2_ui.py on a miniature J2
# ======================================================================================================================
MINI_CSS = "\n/* Theme: a miniature, with a middle dot · and a trailing newline */\n:root{color-scheme:dark;--bg:#111}\n"
MINI_PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>J2 Department</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Mini&display=swap">
<style>@@CSS@@</style>
<script>/* the viewer's Appearance before the first paint (Run settings sets it): light, dark or system; dark by default */
document.documentElement.dataset.theme = "dark";</script>
</head>
<body class="simple">
<div id="sview">
  <section class="sland" id="sland" aria-label="Start">
    <form class="sbox" id="lform"><textarea id="lbox"></textarea>
        <div class="sbrow"><div class="schips" id="schips"></div><button class="sgo" id="lsend" type="submit">Start</button></div></form>
    <div class="slrow"><button type="button" class="screwg" id="slandteam">Your team</button><button type="button" class="sauto" id="sautoland" role="switch" aria-checked="false">Decide for me</button>
      <span class="slsep" aria-hidden="true"></span><a class="slq" href="/library?view=detail">Template library</a><button type="button" class="slink" id="slanddetail">Detailed view</button></div>
  </section>
  <section class="swork" id="swork" hidden>
    <form class="scbox" id="sform"><input id="sbox" aria-label="Your message" placeholder="Ask for a change…" autocomplete="off"><button class="sgo" id="ssend" type="submit" aria-label="Send"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></form>
    <div class="sprev" id="sprevbox"><iframe id="sframe" title="Your result"></iframe><iframe id="sframe2" class="next" title="Your result, next version" tabindex="-1" aria-hidden="true"></iframe></div>
  </section>
</div>
<div id="dview">
<nav class="rail tabs" id="rail" aria-label="Detailed view sections">
  <button type="button" class="ri s-map" data-ri="map" aria-expanded="false"><span class="rlbl">Map</span></button>
  <button type="button" class="ri s-chat" id="gochat"><span class="rlbl">Simple view</span></button>
  <div class="rfly" id="rfly" hidden><div class="railsub" id="railsub"></div></div>
</nav>
    <div class="pane preview" id="pane-preview" hidden><iframe id="frame" title="Preview" src="/site/latest"></iframe></div>
    <div class="pane" id="pane-map"></div>
    <div class="pane" id="pane-style" hidden></div>
<aside id="agentdrawer" class="agentdrawer" hidden role="dialog" aria-labelledby="adtitle"></aside>
<dialog id="detail"></dialog>
</div>
<script src="vendor/d3.min.js"></script>
<script>
const WHO = {user: ["Requester (you)", "R"]};
const runQ = () => viewRun ? "&run=" + encodeURIComponent(viewRun) : "";
async function loadFeed(force){
  try { const r = await fetch(`/api/activity?who=${CHATFN}${runQ()}`); if (r.ok){ const v = await r.json();
    for (const k of Object.keys(FEED)) delete FEED[k]; Object.assign(FEED, v); } } catch (e) {}
  paintFeed();
}
const TABHINT = {priorities: "How the Prioritiser ranked the work each cycle, what it deferred and why.", runsettings: "How the app looks, and which run you are looking at."};
function showTab(name){
  $("wtitle").textContent = name;
  ["wcrumb", "wcnt"].forEach(i => $(i).hidden = !crumb); document.querySelector("#dview .wbar").hidden = name === "map"; document.querySelector("#dview .work").classList.toggle("mapfit", name === "map"); railReveal(name);
  ["preview","goal","workflows","conflicts","priorities","timeline","audit","charter","docs","artifacts","board","library","story","map","style","lessons","playbooks","report","rundetails","runsettings"].forEach(t => $("pane-"+t).hidden = t !== name);
}
function sFrameSetup(f){
  const d = sDoc(f); if (!d) return;
  if (!d.getElementById("j2s-style")){ const st = d.createElement("style"); st.id = "j2s-style";
    (d.head || d.body).appendChild(st);
    { const fl = d.createElement("link"); fl.rel = "stylesheet"; fl.href = "https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&display=swap"; (d.head || d.body).appendChild(fl); } }
}
const motionKey = svg => {
  return `j2pos:${(typeof viewRun !== "undefined" && viewRun) || "live"}:${v}`; };
async function openAgent(id){
  if (MAPPIN){ MAPPIN = ""; paintMap(); }
}
const libLink = t => t.artifact ? libHref(t.artifact) : `/library?q=${encodeURIComponent(t.name)}`;
const libHref = (art, sec, name, ver) => `/library?open=${encodeURIComponent(art)}`;
const runHref = id => `/?run=${encodeURIComponent(id)}&view=detail&tab=library`;
const recent = x => `<a href="/?run=${encodeURIComponent(x.id)}&view=simple"><span>${x.title}</span></a>`;
$("shome").onclick = async () => {
  if (viewRun || (state && state.saved)){ location.href = "/?view=simple"; return; }
  await fetch("/api/reset", {method: "POST"}); location.href = "/?view=simple"; };
function setView(v){
  if (location.pathname === "/library") return;      // the catalog page keeps its own ?view=
}
const CAT = {on: location.pathname === "/library", loaded: false};
const back = view => `/?${viewRun ? "run=" + encodeURIComponent(viewRun) + "&" : ""}view=${view}`;
const rq = viewRun ? "&run=" + encodeURIComponent(viewRun) : "";
const railItem = `<button type="button" class="rgo" data-catgo="/library?view=artifacts${rq}" aria-current="${CAT.on}">Artifacts</button>`
  + `<button type="button" class="rgo" data-catgo="/library?view=templates${rq}" aria-current="${CAT.on}">Artifact templates</button>`;
const shelfHref = (view, open, extra) => `/library?view=${view}${open ? "&open=" + open : ""}${extra || ""}`;
const rtHref = (id, keys) => `/?view=simple&template=${encodeURIComponent(id)}&workflows=${encodeURIComponent(keys)}`;
const catUrl = q => history.replaceState(history.state, "", "/library?" + q.toString().replace(/%2F/g, "/"));
const rtName = u => `<a href="/library?view=templates&rt=${encodeURIComponent(u.id)}" data-rtlink="1">${esc(u.name)}</a>`;
const madeRun = s => shelfRow("Made from run", s.made_by && s.made_by.run ? `<a href="${esc(`/library?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}">${esc(s.made_by.run)}</a>` : nr);
const madeBy = s => shelfRow("Made by run", s.made_by && s.made_by.run ? `<a href="${esc(`/library?view=artifacts&run=${encodeURIComponent(s.made_by.run)}`)}">${esc(s.made_by.run)}</a> ${esc(s.made_by.workflow || "")}` : nr);
const RAILDIM = {priorities: s => !prioModel(s).has && "no ranking records"};
function prioModel(s){ return {status: !has ? "no ranking records" : "some"}; }
function renderPriorities(s){
  if (!p.has) return `<p class="empty">No ranking records in this run: nothing was recorded.</p>`;
  return `<h4>Funded, in the order it ranked them</h4>`;
}
const railStatus = s => ({prio: p.has ? "n credits" : "no ranking records"});
const sNum = n => n === 1 ? "one part" : `${n} parts`, sCap = t => t.charAt(0).toUpperCase() + t.slice(1);
function sCrew(s, M){
  const th = s.thinking, live = s.status === "running", open = needsYou(s).length > 0 && !live && !s.saved, t = {};
  const qp = M.parts.find(p => p.st === "ask");
  if (open){ t.asha.line = "Has a question for you"; t.asha.ask = true; }
  else t.asha.line = live ? "Keeping things on track" : "Ready when you are";
  ["mira", "kabir", "dev"].forEach(k => { const m = t[k];
    if (qp && qp.person === k){ const b = SV.bat && SV.bat.park; m.line = "Parked on your answer"; m.ask = true; m.cls = "park"; }
    else m.line = sCap(`${sNum(1)} coming up`); });
  ["mira", "kabir", "dev", "nora"].forEach(k => { const b = !t[k].ask && sBatLine(k); if (b) Object.assign(t[k], b); });
  return t;
}
const PLAIN = [[/@[\w-]+[,:]?/g, ""], [/\bbudgets?\b/gi, "effort"]];
const STAGES = [];
const failed = s => !!s.error || /^(Crashed|Stopped)/.test(s.outcome || "");
`placeholder="${one ? "Or say it in your own words…" : "Type your answer…"}"`; `${artMark(r.ran ? r.exit === 0 : null)}<span class="aev">${esc(r.evidence || "")}</span></span></li>`)}</div>` : "")
    + artFiles(x); }
pk = ph + "|" + p.n + "|" + p.m + "|" + pct; `<small>${p.m ? `${p.n} of ${p.m} parts built` : ""}</small>`; (prioModel(s).total != null ? ` · budget ${prioModel(s).total} credits` : "")
const mapClean = t => String(t ?? "").replace(/@[\w-]+[,:]?\s*/g, "").trim();
function paintMap(){ paint($("pane-map"), renderMap(MAP)); }
function mapChip(m){
  const st = m.status || {}, ns = m.nodes || [];
  return ["Running", "running"];
}
async function poll(){
    $("typing").innerHTML = s.thinking ? `<b style="color:${col(s.thinking)}">${esc(who(s.thinking)[0])}</b> is working…`
      : s.status === "running" ? "Working…" : s.status === "waiting" ? "Your turn." : "";
}
async function sendText(text){
  if (!text) return;
  await fetch("/api/say", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(RTNEW.id && !RTNEW.sent ? {text, template: RTNEW.id, workflows: RTNEW.keys} : {text})});
  if (RTNEW.id) RTNEW.sent = true;
}
$("lform").addEventListener("submit", e => { e.preventDefault(); const t = $("lbox").value.trim(); if (!t) return; $("lbox").value = ""; $("lsend").disabled = true; sendText(t); });
function qCard(s, kind, live){ let h = "";
  if (ok) h += `<div class="acts"><button type="button" class="pri" data-approve="yes">Approve</button></div>`;
    else if (q.opts.length) h += `<div class="opts"></div>`;
  else h += `<div class="own"><input aria-label="Your answer"></div>`;
  if (later) h += `<p class="qnote">Saved for later.</p>`; }
function artRun(r){ return `<span class="empty">writes only ${esc(r.folder || "")}`
      + ` · ${r.approved ? "approved by you" : "not approved"}</span>`; }
const qa = l => l.match(/^\s+Option \d+: (.*?)(?: \[adds \d+ (?:units|work credits)[^\]]*\])?$/) || l.replace(/ \[adds \d+ (?:units|work credits)[^\]]*\]$/, "");
function sCardClick(e){
  if (b.dataset.approve) return sendText("Yes, approve it.");
  const inp = c.querySelector(".own input");
  if (b.dataset.own !== undefined) return; }
function sChat(s){ const busy = s.status === "running" || !!s.saved;
  $("sbox").disabled = $("ssend").disabled = busy; }
$("sform").addEventListener("submit", e => { e.preventDefault(); const t = $("sbox").value.trim(); if (!t || $("sbox").disabled) return; $("sbox").value = ""; sendText(t); });
const TABSUB = {rundetails: "run id, model, budget", runsettings: "appearance, what to build, saved runs"};
document.addEventListener("keydown", e => { if (e.key === "Escape" && CHAT.on && !document.body.classList.contains("simple") && !(RAIL && RAIL.open) && !$("detail").open && $("agentdrawer").hidden) chatSet(false); });
arts: [], rts: [], types: [], sel: {art: "", sec: "", rt: ""}
function renderCatBody(){      // the list and the details pane of the chosen shelf
  if (CAT.view === "artifacts"){ const cur = shelfCurArt();
aria-selected="${CAT.view === "templates"}">Artifact template
"Artifacts" : "Artifact templates";
"Finished work from the projects saved on this computer" : "Starting points
plural((CAT.arts || []).length, "artifact") : `${plural((CAT.rts
    if (CAT.view === "artifacts"){ const a = shelfCurArt(); if (a && CAT.sel.art) q.set("open", a.id); }
CAT.arts = d.artifacts || []; CAT.rts = sh.run_templates || [];
templates: "templates", artifact: "templates"}[q.get("view")]
const libBadge = m => m === true ?
libBadge(a.mock), a === cur, a.highlight ? "run" : "")
${esc(cur.date)} ${libBadge(cur.mock)}</div>
shelfRow("Live or mock", libBadge(s.mock)) + shelfRow("File"
const shelfCurArt = rows => {
${shelfView("artifact", cur.id)}
`<div class="rtuse"><a class="ghost rtmain" data-rtuse="all" href="${esc(rtHref(t.id, "all"))}">Use this template</a>`
(want.length ? `<a class="ghost" data-rtuse="sel" href=
<small>Run templates are off on this server (J2_RUN_TEMPLATES=1 turns them on), so this brief would run without the template.</small>
const note = !want.length ? "Use the whole template, or tick only
const pane = !cur ? '<p class="empty">Nothing to show.</p>' : `<h2 data-shelftitle="1">${esc(cur.label)}
if (!rows.length) return '<p class="empty">Nothing matches. This shelf shows the finished work saved on this computer.</p>';
  $("timing").innerHTML = timingHtml(t); }
loadTiming();
<li data-shelffilepath="${esc(f.path)}"><span class="code">${esc(f.path)}</span>
${CAT.run ? `<span class="empty" data-shelfrun="1">Marked: what ${esc(CAT.run)} produced or used</span>` : ""}</div><div id="catbody"></div>`;
const row = v => `<button><b>${esc(v.name)}</b>${v.generic ? "" : " v" + esc(v.version)}</button> ` + ` ${v.generic ? "" : libBadge(v.mock)} ${shelfMark(v.highlight)}`
const pane = rt ? `<h2 data-rtname="1">${esc(rt.name)} ${shelfMark(rt.highlight)}</h2><div class="aby">A whole project you can start again for a new business. Its details are left blank.</div>` : "";
const apane = `<h2>${esc(cur.label)} ${shelfMark(cur.highlight ? "run" : "")}</h2><div class="aby">${esc(cur.run)} · ${esc(cur.date)}</div>`;
${esc(a.run)} · ${plural((a.sections || []).length, "section")}`
if (!CAT.on) poll();
</script>
</body>
</html>
""".replace("@@CSS@@", MINI_CSS)
MINI_RENDER = r"""// mini render harness
const fs = require("fs"), vm = require("vm");
const src = fs.readFileSync(html, "utf8"), scripts = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const d3file = require("path").join(__dirname, "vendor", "d3.min.js");      // the page's one library
if (/<script src="vendor\/d3\.min\.js"><\/script>/.test(src) && fs.existsSync(d3file)) vm.runInContext(fs.readFileSync(d3file, "utf8"), ctx);
vm.runInContext(scripts[scripts.length - 1][1], ctx);
const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
"""
MINI_LAYOUT = r"""// mini layout harness
const fs = require("fs"), vm = require("vm");
const scripts = [...fs.readFileSync(process.argv[2], "utf8").matchAll(/<script>([\s\S]*?)<\/script>/g)];
vm.runInContext(scripts[scripts.length - 1][1], ctx);
const maps = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
"""
MINI_D3 = b"// https://d3js.org v7.9.0 mini\r\n(function(){})();\xc2\xb7\n"          # CRLF and a middle dot: copied byte for byte
MINI_LICENSE = b"ISC mini licence\n"
MINI_README = b"d3 7.9.0 mini readme\r\n"
OUTPUTS = ["pages/j2_graph_layout.js", "pages/j2_ui.html", "pages/j2_ui_render.js", "static/css/j2.css",
           "static/vendor/README.md", "static/vendor/d3-LICENSE", "static/vendor/d3.min.js"]
PIN = "00efb179e21cb79fae157a0679e819921ac37726"


def make_j2(base: Path, **replace: tuple[tuple[str, str], ...]) -> Path:
    """An extraction of prototypes/j2 in miniature. `replace` swaps text in a file: page=((old, new), ...), render=..., layout=..."""
    j2 = base / "j2"
    (j2 / "vendor").mkdir(parents=True)
    texts = {"page": MINI_PAGE, "render": MINI_RENDER, "layout": MINI_LAYOUT}
    for key, pairs in replace.items():
        for old, new in pairs:
            assert old in texts[key], old
            texts[key] = texts[key].replace(old, new)
    (j2 / "j2_ui.html").write_bytes(texts["page"].encode())
    (j2 / "j2_ui_render.js").write_bytes(texts["render"].encode())
    (j2 / "j2_graph_layout.js").write_bytes(texts["layout"].encode())
    (j2 / "vendor" / "d3.min.js").write_bytes(MINI_D3)
    (j2 / "vendor" / "d3-LICENSE").write_bytes(MINI_LICENSE)
    (j2 / "vendor" / "README.md").write_bytes(MINI_README)
    return j2


def tree(base: Path) -> dict[str, bytes]:
    return {p.relative_to(base).as_posix(): p.read_bytes() for p in sorted(base.rglob("*")) if p.is_file()}


def run(capsys, *args) -> tuple[int, str, str]:
    code = port.main([str(a) for a in args])
    out = capsys.readouterr()
    return code, out.out, out.err


@pytest.fixture()
def ported(tmp_path, capsys):
    """A miniature J2 ported into an empty repository root: (j2, root)."""
    j2, root = make_j2(tmp_path), tmp_path / "repo"
    root.mkdir()
    assert run(capsys, "--j2", j2, "--root", root)[0] == 0
    return j2, root


def test_the_miniature_holds_every_anchor_of_the_design_table_the_counts_it_states():
    for edit in port.PAGE_EDITS:
        assert edit.found(MINI_PAGE) == COUNTS[edit.id], edit.id


def test_the_port_writes_the_seven_files_under_sutra_app_ui_and_never_the_frozen_sheet(ported):
    _, root = ported
    assert sorted(tree(root)) == sorted(f"sutra_app/ui/{name}" for name in OUTPUTS)
    assert not any("j2-shell" in name or "run-settings" in name for name in tree(root))


@pytest.mark.parametrize("case", EDIT_IDS)
def test_the_ported_miniature_page_holds_every_edit(ported, case):
    check_case(read(ported[1] / "sutra_app" / "ui" / "pages" / "j2_ui.html"), case)


def test_the_style_sheet_is_the_style_block_inner_text_byte_for_byte(ported):
    assert (ported[1] / "sutra_app/ui/static/css/j2.css").read_bytes() == MINI_CSS.encode()


def test_the_vendor_files_are_copied_byte_for_byte(ported):
    vendor = ported[1] / "sutra_app/ui/static/vendor"
    assert (vendor / "d3.min.js").read_bytes() == MINI_D3
    assert (vendor / "d3-LICENSE").read_bytes() == MINI_LICENSE and (vendor / "README.md").read_bytes() == MINI_README


def test_the_harness_copies_get_exactly_their_documented_changes(ported):
    pages = ported[1] / "sutra_app/ui/pages"
    ctx_load = ('const ctxfile = require("path").join(__dirname, "..", "static", "js", "sutra_ctx.js");'
                "      // the page's first script (SutraCtx), run in the stub as the browser runs it, before the page script\n"
                'vm.runInContext(fs.readFileSync(ctxfile, "utf8"), ctx);\n')
    run_page = "vm.runInContext(scripts[scripts.length - 1][1], ctx);\n"
    assert read(pages / "j2_ui_render.js") == (MINI_RENDER
        .replace('"vendor", "d3.min.js"', '"..", "static", "vendor", "d3.min.js"')
        .replace(r'/<script src="vendor\/d3\.min\.js"><\/script>/', r'/<script src="\/ui\/vendor\/d3\.min\.js"><\/script>/')
        .replace(run_page, ctx_load + run_page))
    assert read(pages / "j2_graph_layout.js") == MINI_LAYOUT.replace(run_page, ctx_load + run_page)


def test_a_second_port_gives_the_same_bytes(tmp_path, capsys):
    j2, other = make_j2(tmp_path), tmp_path / "other"
    first = tmp_path / "first"
    assert run(capsys, "--j2", j2, "--root", first)[0] == 0 and run(capsys, "--j2", j2, "--root", other)[0] == 0
    assert run(capsys, "--j2", j2, "--root", other)[0] == 0           # over its own output: still the same
    assert tree(first) == tree(other)


def test_check_is_quiet_about_files_in_step_and_writes_nothing(ported, capsys):
    j2, root = ported
    before = tree(root)
    code, out, err = run(capsys, "--j2", j2, "--root", root, "--check")
    assert (code, err) == (0, "") and out.startswith("ok: the 105 anchors of the page edits match their counts, ")
    assert "and the 7 committed files equal a fresh port of J2 " in out
    assert tree(root) == before


def test_check_fails_and_names_a_changed_file(ported, capsys):
    j2, root = ported
    page = root / "sutra_app/ui/pages/j2_ui.html"
    page.write_bytes(page.read_bytes() + b" ")
    code, out, err = run(capsys, "--j2", j2, "--root", root, "--check")
    assert code == 1 and out == "" and "differ from a fresh port" in err and "differs: sutra_app/ui/pages/j2_ui.html" in err
    assert err.count("differs:") == 1 and "missing:" not in err


def test_check_notices_a_change_in_each_of_the_seven_files(ported, capsys):
    j2, root = ported
    for name in OUTPUTS:
        target = root / "sutra_app/ui" / name
        original = target.read_bytes()
        target.write_bytes(original[:-1] + (b"!" if original[-1:] != b"!" else b"?"))
        code, _, err = run(capsys, "--j2", j2, "--root", root, "--check")
        assert code == 1 and err.count("differs:") == 1 and f"differs: sutra_app/ui/{name}\n" in err, name
        target.write_bytes(original)
    assert run(capsys, "--j2", j2, "--root", root, "--check")[0] == 0


def test_check_fails_and_names_a_missing_file_and_does_not_create_it(ported, capsys):
    j2, root = ported
    (root / "sutra_app/ui/static/css/j2.css").unlink()
    code, _, err = run(capsys, "--j2", j2, "--root", root, "--check")
    assert code == 1 and "missing: sutra_app/ui/static/css/j2.css" in err
    assert not (root / "sutra_app/ui/static/css/j2.css").exists()


def test_check_on_an_empty_root_reports_every_file_missing(tmp_path, capsys):
    root = tmp_path / "empty"
    root.mkdir()
    code, _, err = run(capsys, "--j2", make_j2(tmp_path), "--root", root, "--check")
    assert code == 1 and err.count("missing:") == 7 and tree(root) == {}


def test_the_port_replaces_files_that_are_there(ported, capsys):
    j2, root = ported
    page = root / "sutra_app/ui/pages/j2_ui.html"
    page.write_bytes(b"hand edited")
    assert run(capsys, "--j2", j2, "--root", root)[0] == 0
    assert run(capsys, "--j2", j2, "--root", root, "--check")[0] == 0 and page.read_bytes() != b"hand edited"


def test_the_port_prints_what_it_wrote(tmp_path, capsys):
    root = tmp_path / "repo"
    code, out, _ = run(capsys, "--j2", make_j2(tmp_path), "--root", root)
    assert code == 0 and out.startswith("ported J2 ") and "wrote 7 files under sutra_app/ui" in out
    assert "pages/j2_ui.html (" in out and "static/vendor/d3.min.js (" in out


def test_the_commit_flag_names_the_commit_in_short_form_in_both_modes(tmp_path, capsys):
    j2, root = make_j2(tmp_path), tmp_path / "repo"
    code, out, _ = run(capsys, "--j2", j2, "--commit", PIN, "--root", root)
    assert code == 0 and out.startswith(f"ported J2 {PIN[:7]}: wrote 7 files")
    code, out, err = run(capsys, "--j2", j2, "--commit", PIN, "--root", root, "--check")
    assert (code, err) == (0, "") and out.endswith(f"equal a fresh port of J2 {PIN[:7]}\n")
    page = root / "sutra_app/ui/pages/j2_ui.html"
    page.write_bytes(page.read_bytes() + b" ")
    assert f"differ from a fresh port of J2 {PIN[:7]}:" in run(capsys, "--j2", j2, "--commit", PIN, "--root", root, "--check")[2]


def test_an_extraction_has_no_repository_to_ask_so_without_the_flag_the_commit_is_unknown(tmp_path, capsys, monkeypatch):
    monkeypatch.setattr(port.subprocess, "run", lambda *a, **k: (_ for _ in ()).throw(FileNotFoundError("git")))
    assert port.j2_commit(make_j2(tmp_path)) == "unknown"
    assert port.j2_commit(make_j2(tmp_path / "other"), PIN) == PIN[:7]          # the flag needs no git at all
    assert port.j2_commit(make_j2(tmp_path / "third"), "  " + PIN + "\n") == PIN[:7]


def test_drift_stops_the_port_names_every_edit_with_its_counts_and_writes_nothing(tmp_path, capsys):
    j2 = make_j2(tmp_path, page=(("const runQ = () => viewRun ?", "const runQ = () => viewRunX ?"),
                                 ("async function openAgent(id){", "async function openAgentX(id){")))
    root = tmp_path / "repo"
    code, out, err = run(capsys, "--j2", j2, "--root", root)
    assert code == 1 and out == "" and not root.exists()
    assert err.startswith("DRIFT: J2's j2_ui.html no longer matches the port:\n")
    assert "  E4: expected 1 match, found 0\n" in err and "  E11: expected 1 match, found 0\n" in err
    assert "E1:" not in err and "E2a:" not in err and "No file was written" in err


def test_an_anchor_that_appears_twice_is_drift_too(tmp_path, capsys):
    d3_tag = '<script src="vendor/d3.min.js"></script>'
    j2 = make_j2(tmp_path, page=((d3_tag, d3_tag + "\n" + d3_tag),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo")
    assert code == 1 and "  E3: expected 1 match, found 2\n" in err


def test_each_of_the_three_iframes_has_its_own_edit(tmp_path, capsys):
    j2 = make_j2(tmp_path, page=(('<iframe id="frame" title="Preview" src="/site/latest"></iframe>', ""),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo")
    assert code == 1 and "  E2a: expected 1 match, found 0\n" in err and "E2b" not in err and "E2c" not in err
    j2 = make_j2(tmp_path / "b", page=(('<iframe id="sframe" title="Your result"></iframe>', '<iframe id="sframe" title="Your result" src="/site/latest"></iframe>'),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo2")
    assert code == 1 and "  E2b: expected 1 match, found 0\n" in err and "E2a" not in err and "E2c" not in err
    j2 = make_j2(tmp_path / "c", page=((' tabindex="-1" aria-hidden="true"></iframe>', ' tabindex="0"></iframe>'),))      # the studio's second frame changed
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo3")
    assert code == 1 and "  E2c: expected 1 match, found 0\n" in err and "E2a" not in err and "E2b" not in err


def test_the_counts_that_are_not_one_are_checked_both_ways(tmp_path, capsys):
    # E13b is three places (the tab's empty line, its status and the rail's status), E20d two (setView and the catalog's CAT.on)
    one_less = MINI_PAGE.replace('"no ranking records"', '"no ranking record"', 1)
    j2 = make_j2(tmp_path, page=((MINI_PAGE, one_less),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo")
    assert code == 1 and "  E13b: expected 3 matches, found 2\n" in err
    j2 = make_j2(tmp_path / "b", page=(('if (location.pathname === "/library") return;', 'if (location.pathname === "/lib") return;'),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo2")
    assert code == 1 and "  E20d: expected 2 matches, found 1\n" in err
    j2 = make_j2(tmp_path / "c", page=(("</script>\n</body>", "</script>\n</body>\n<script>1</script>\n</body>"),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo3")
    assert code == 1 and "  E12: expected 1 match, found 2\n" in err
    # E20i is the two places New project goes back to the start page; E19, E20g and E20h are one each
    j2 = make_j2(tmp_path / "d", page=(('{ location.href = "/?view=simple"; return; }', '{ location.href = "/?view=other"; return; }'),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo4")
    assert code == 1 and "  E20i: expected 2 matches, found 1\n" in err
    j2 = make_j2(tmp_path / "e", page=(('<div class="slrow">', '<div class="slrow2">'),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo5")
    assert code == 1 and "  E19: expected 1 match, found 0\n" in err


def test_a_page_without_the_font_and_style_block_is_drift_in_e1(tmp_path, capsys):
    j2 = make_j2(tmp_path, page=(("<style>", "<style data-x>"),))
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo")
    assert code == 1 and "  E1: expected 1 match, found 0\n" in err


def test_the_style_block_that_page_script_writes_into_svg_can_never_be_taken_for_the_page_style(tmp_path, capsys):
    svg = "const svgStyle = `<svg><style>.a{fill:red}</style></svg>`;\n"
    j2 = make_j2(tmp_path, page=(("if (!CAT.on) poll();\n</script>", svg + "if (!CAT.on) poll();\n</script>"),))
    root = tmp_path / "repo"
    assert run(capsys, "--j2", j2, "--root", root)[0] == 0
    assert (root / "sutra_app/ui/static/css/j2.css").read_bytes() == MINI_CSS.encode()
    assert svg in read(root / "sutra_app/ui/pages/j2_ui.html")


def test_a_drifted_harness_stops_the_port_in_the_same_way(tmp_path, capsys):
    j2 = make_j2(tmp_path, render=(('"vendor", "d3.min.js"', '"lib", "d3.min.js"'),), layout=(("scripts[scripts.length - 1][1]", "scripts[0][1]"),))
    code, out, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo")
    assert code == 1 and out == "" and err.startswith("DRIFT: J2's j2_ui_render.js no longer matches the port:\n  H2: expected 1 match, found 0\n")
    assert not (tmp_path / "repo").exists()
    (j2 / "j2_ui_render.js").write_bytes(MINI_RENDER.encode())
    code, _, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo")
    assert code == 1 and err.startswith("DRIFT: J2's j2_graph_layout.js no longer matches the port:\n  H1: expected 1 match, found 0\n")


def test_a_folder_that_is_not_an_extraction_of_prototypes_j2_exits_two_and_names_what_is_missing(tmp_path, capsys):
    j2 = make_j2(tmp_path)
    (j2 / "vendor" / "d3.min.js").unlink()
    (j2 / "j2_ui.html").unlink()
    code, out, err = run(capsys, "--j2", j2, "--root", tmp_path / "repo")
    assert code == 2 and out == "" and err == f"error: {j2} is not an extraction of prototypes/j2: missing j2_ui.html, vendor/d3.min.js\n"
    assert not (tmp_path / "repo").exists()


def test_without_j2_the_script_is_a_usage_error(capsys):
    with pytest.raises(SystemExit) as stop:
        port.main([])
    assert stop.value.code == 2 and "--j2 is required" in capsys.readouterr().err


def test_the_help_and_the_docstring_say_what_j2_is_and_name_no_other_source(capsys):
    with pytest.raises(SystemExit):
        port.main(["--help"])
    help_text = capsys.readouterr().out
    assert "prototypes/j2" in help_text and "--commit" in help_text
    assert "prototypes/j2" in port.__doc__ and "git archive" in port.__doc__ and "--commit" in port.__doc__


def test_j2_is_only_read(tmp_path, capsys):
    j2 = make_j2(tmp_path)
    before = tree(j2)
    for path in [j2, *j2.rglob("*")]:
        path.chmod(path.stat().st_mode & ~(stat.S_IWUSR | stat.S_IWGRP | stat.S_IWOTH))
    try:
        assert run(capsys, "--j2", j2, "--root", tmp_path / "repo")[0] == 0
        assert run(capsys, "--j2", j2, "--root", tmp_path / "repo", "--check")[0] == 0
    finally:
        for path in [j2, *j2.rglob("*")]:
            path.chmod(path.stat().st_mode | stat.S_IWUSR)
    assert tree(j2) == before and sorted(p.name for p in j2.iterdir()) == ["j2_graph_layout.js", "j2_ui.html", "j2_ui_render.js", "vendor"]


@pytest.mark.skipif(shutil.which("git") is None, reason="git is not installed")
def test_the_flag_wins_over_the_head_of_a_repository_the_folder_happens_to_sit_in(tmp_path, capsys):
    j2 = make_j2(tmp_path)
    assert port.j2_commit(j2) == "unknown"                                             # a scratch folder is in no repository
    env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_SYSTEM": os.devnull}
    git = lambda *args: subprocess.run(["git", "-C", str(j2), "-c", "user.name=t", "-c", "user.email=t@t", *args], check=True, capture_output=True, env=env)
    git("init", "-q")
    git("add", ".")
    git("commit", "-q", "-m", "mini j2")
    head = subprocess.run(["git", "-C", str(j2), "rev-parse", "HEAD"], capture_output=True, text=True, env=env).stdout.strip()
    assert port.j2_commit(j2) == head[:7]                                              # no flag: git answers
    assert port.j2_commit(j2, PIN) == PIN[:7] != head[:7]                              # the flag names the pin
    assert f"ported J2 {head[:7]}:" in run(capsys, "--j2", j2, "--root", tmp_path / "repo")[1]
    assert f"ported J2 {PIN[:7]}:" in run(capsys, "--j2", j2, "--commit", PIN, "--root", tmp_path / "repo2")[1]


def test_a_missing_git_does_not_stop_the_port(tmp_path, capsys, monkeypatch):
    def no_git(*args, **kwargs):
        raise FileNotFoundError("git")
    monkeypatch.setattr(port.subprocess, "run", no_git)
    code, out, _ = run(capsys, "--j2", make_j2(tmp_path), "--root", tmp_path / "repo")
    assert code == 0 and out.startswith("ported J2 unknown:")


# ----------------------------------------------------------------------------------------------------------------------
# The script's own table
# ----------------------------------------------------------------------------------------------------------------------
def test_e13_words_are_the_four_pairs_of_the_design_and_the_script_prints_them_as_json(capsys):
    assert port.E13_WORDS == (
        ("How the Prioritiser ranked the work each cycle", "How the Prioritiser priced the work each cycle", 1),
        ("no ranking records", "no pricing records", 3),
        ("No ranking records in this run", "No pricing records in this run", 1),
        ("Funded, in the order it ranked them", "Funded, in registration order; Coordination sets the run order", 1),
    )
    code, out, _ = run(capsys, "--e13-json")
    assert code == 0 and json.loads(out) == [list(pair) for pair in port.E13_WORDS]


def test_the_edit_table_has_the_design_ids_and_counts():
    assert [(edit.id, edit.count) for edit in port.PAGE_EDITS] == [(edit, COUNTS[edit]) for edit in EDIT_IDS]
    assert len(port.PAGE_EDITS) == 105
    assert [(e.id, e.count) for e in port.RENDER_EDITS] == [("H1", 1), ("H2", 1), ("H3", 1)]
    assert [(e.id, e.count) for e in port.LAYOUT_EDITS] == [("H1", 1)]
    for retired in ("RUN_SETTINGS_EDITS", "OUTPUT_EDITS", "RUN_SETTINGS_CSS"):
        assert not hasattr(port, retired), retired


def test_the_modules_of_e12_are_the_ones_the_design_lists_in_order():
    assert list(port.MODULES) == MODULES


def test_no_edit_looks_for_text_another_edit_writes():
    for edit in port.PAGE_EDITS + port.RENDER_EDITS:
        for other in port.PAGE_EDITS + port.RENDER_EDITS:
            if other is not edit and isinstance(edit.old, str):
                assert edit.old not in other.new, (edit.id, other.id)


# ======================================================================================================================
# 3. The real extraction of prototypes/j2 (opt in)
# ======================================================================================================================
J2_CHECKOUT = os.environ.get("SUTRA_J2_CHECKOUT")


@pytest.mark.skipif(not J2_CHECKOUT, reason="set SUTRA_J2_CHECKOUT=<an extraction of prototypes/j2 of this repository> to compare with the real J2")
def test_a_fresh_port_of_the_real_j2_equals_the_committed_files_and_leaves_j2_alone(capsys):
    j2 = Path(J2_CHECKOUT)
    watched = [j2 / name for name in port.J2_FILES]
    before = [p.read_bytes() for p in watched]
    code, out, err = run(capsys, "--j2", j2, "--commit", PIN, "--check")
    assert (code, err) == (0, ""), out + err
    assert out.startswith("ok: the 105 anchors of the page edits match their counts, and the 7 committed files equal a fresh port of J2 ")
    assert [p.read_bytes() for p in watched] == before
