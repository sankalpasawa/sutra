/* library_ext.js - Sutra's own behaviour on the library page (/d/<team>/library), added without editing J2's page script (D475).

   The page is J2's, ported; what Sutra adds to it lives here and is loaded by dept_ext.js on the library page only, after start_from.js.

     "Start from this"   a click on [data-act="start-from"] in the catalog (the button the page's E38 draws in the header of a finished artifact) opens
                         StartFrom's box under the button. The run's own team is looked up from the run (the library lists every team's work).

     The tabs            the page's two tab lists (the three shelves; Summary / Agent-readable / Human-readable of an item) carry role="tab" but had no arrow
                         keys and no panel (bug 5 of the template library audit). Here: Left and Right move to the tab beside (round the ends), Home and End to
                         the first and the last, and the tab that gets the focus is opened, as a tab list does; the open tab is the one Tab reaches
                         (tabindex 0, the others -1); each tab names what it shows (aria-controls) and that box is a tabpanel named by its tab. The page
                         draws its tabs again when one is opened, so all of it is put back after every repaint (a MutationObserver on the catalog).

     A file of an artifact   on the Artifacts shelf a folder artifact lists its files; each is a button (the page's E42). A click opens the file in the detail
                         pane, in place of the list, with the viewer of the run page's Files tab (ResultView.viewerFor and ResultView.fileBody): Markdown as a
                         document, a page and a picture in a frame that runs no script (the same /view the Files tab frames), code and other text in
                         monospace, CSV as a table, JSON as RunResult's folding tree. The text comes from /api/artifact, the route the Files tab reads: it
                         serves only a file the run's own list names, at most 2 MB, with the app's redaction. A long text shows its first part and "Show
                         all". "All files" goes back to the list; Download is the Files tab's link. "Open file" and "Show in folder" (D500) post to /api/artifact/open and
                         /api/artifact/folder with the file's name and its run; the server finds the file in the run's own list and says, in plain words, when it will not open it.

     A program's scripts     an artifact whose row says `is_program` is a program (the server says so from the form's own data). Its files are drawn in groups in place of the flat list: "Scripts" (the entry
                         script with the command it ran with and how its last real run ended, the test scripts with their results, then the other code),
                         "Documents", "Data and settings", "Other files". The entry and the tests are what the RUN RECORDED (GET /api/artifact/program, asked when the detail opens, from
                         its receipts: views.artifact_extra; its command and its folder arrive with names only, D500: no absolute path, no value); everything else is grouped by the kind of file its extension says. No file is put anywhere
                         because of its name. Every file is still a button that opens in the viewer above.

     LibraryExt.init()   once; returns false when it has run already or there is no document
     LibraryExt.groupFiles(files, program)   {scripts: [{path, bytes, role: "entry" | "test" | "code", test}], documents, data, other}, pure
     LibraryExt.programHtml(artifact, {program, pending})   the grouped view's HTML for a program artifact, pure; `pending`: the facts are not here yet
     LibraryExt.fileName(artifact, path)   the file's name in its run ("<the artifact's folder>/<path>"), or "" when either part is not a plain path
     LibraryExt.firstPart(text, max)       the text up to `max` characters, cut at the end of a line; the whole text when it is shorter
     LibraryExt.viewerHtml(o)              the viewer's HTML for {path, name, run, kind, text, all, loading, failed}, pure
     LibraryExt.state()  {started}
     LibraryExt.step(key, index, count)   the index a key moves to in a list of `count` tabs, or -1 for a key that is not one of the four

   A classic script with ONE global, LibraryExt; in node it is module.exports. */
(function (root) {
  "use strict";

  const S = {started: false};
  const doc = () => root.document || null;
  // the page's own buttons: no new look on the library page
  const BOX = Object.freeze({box: "startfrom", input: "", start: "ghost", cancel: "ghost"});

  function onClick(e) {
    const b = e && e.target && typeof e.target.closest === "function" ? e.target.closest('#pane-catalog [data-act="start-from"]') : null;
    if (!b || !root.StartFrom || !root.SutraCtx) return false;
    if (typeof e.preventDefault === "function") e.preventDefault();
    root.StartFrom.open(b, {api: root.SutraCtx.api, classes: BOX});
    return true;
  }

  /* ---- the tabs ---- */
  const step = (key, index, count) => (count < 1 ? -1 : key === "ArrowRight" ? (index + 1) % count : key === "ArrowLeft" ? (index - 1 + count) % count
    : key === "Home" ? 0 : key === "End" ? count - 1 : -1);
  const tabsOf = list => Array.from(list.querySelectorAll('[role="tab"]'));
  const set = (el, name, value) => { if (el.getAttribute(name) !== value) el.setAttribute(name, value); };          // never a write that changes nothing: the observer would run again
  const nameOf = tab => (tab.dataset.catview ? '[data-catview="' + tab.dataset.catview + '"]' : tab.dataset.shelftab ? '[data-shelftab="' + tab.dataset.shelftab + '"]' : "");

  function decorate() {
    const d = doc();
    const pane = d && d.getElementById("pane-catalog");
    if (!pane) return 0;
    let n = 0;
    pane.querySelectorAll('[role="tablist"]').forEach(list => {
      const tabs = tabsOf(list);
      const shelf = list.classList.contains("libviews");
      const panel = shelf ? d.getElementById("catbody") : list.nextElementSibling;          // the three shelves show in #catbody; an item's tabs show in the box under them
      const open = tabs.find(t => t.getAttribute("aria-selected") === "true") || tabs[0];
      if (panel) {
        if (!panel.id) panel.id = "shelfpanel";
        set(panel, "role", "tabpanel");
        if (open) set(panel, "aria-label", open.textContent.trim());
      }
      tabs.forEach(t => { set(t, "tabindex", t === open ? "0" : "-1"); if (panel) set(t, "aria-controls", panel.id); n += 1; });
    });
    return n;
  }

  function onKey(e) {
    const tab = e && e.target && typeof e.target.closest === "function" ? e.target.closest('#pane-catalog [role="tablist"] [role="tab"]') : null;
    if (!tab || e.altKey || e.ctrlKey || e.metaKey) return false;
    const tabs = tabsOf(tab.closest('[role="tablist"]'));
    const to = step(e.key, tabs.indexOf(tab), tabs.length);
    if (to < 0) return false;
    e.preventDefault();
    const next = tabs[to];
    const again = nameOf(next);
    if (next !== tab) next.click();                    // the page opens it and draws its tabs again
    const pane = doc().getElementById("pane-catalog");
    const put = () => { decorate(); const now = again && pane ? pane.querySelector('[role="tablist"] ' + again) : null; if (now) now.focus(); };
    put();
    root.setTimeout(put, 0);                            // an item's views load after the click: the focus goes back to the tab once they are drawn
    return true;
  }

  /* ---- a file of an artifact, in the detail pane ---- */
  const PART = 100000;          // characters of a text shown at first; "Show all" draws the rest (the route serves 2 MB at most)
  const FILE_WORDS = Object.freeze({back: "All files", download: "Download", opening: "Opening\u2026", cantShow: "This file can't be shown here (it may be over 2 MB).",
    open: "Open file", folder: "Show in folder", cantOpen: "The computer could not open it.", noAnswer: "The app is not responding.",
    noPreview: "No preview for this kind of file.", all: "Show all",
    showing: (n, total) => "Showing the first " + Math.round(n / 1000).toLocaleString("en-US") + " KB of " + Math.round(total / 1000).toLocaleString("en-US") + " KB."});
  const enc = encodeURIComponent;
  const escHtml = v => String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const plainPath = p => typeof p === "string" && p !== "" && !p.startsWith("/") && !p.split("/").some(x => x === "" || x === "." || x === "..") && !/[\\\0]/.test(p);

  function fileName(artifact, path) {
    const folder = artifact && typeof artifact.file === "string" ? artifact.file.replace(/\/+$/, "") : "";
    return plainPath(folder) && plainPath(path) ? folder + "/" + path : "";
  }

  function firstPart(text, max) {
    const t = String(text), m = max || PART;
    if (t.length <= m) return t;
    const cut = t.lastIndexOf("\n", m);
    return t.slice(0, cut > 0 ? cut : m);
  }

  const withDept = url => (root.SutraCtx && typeof root.SutraCtx.withDept === "function" ? root.SutraCtx.withDept(url) : url);
  const fileUrl = (route, name, run) => withDept(route + "?name=" + enc(name) + "&run=" + enc(run));
  // The team, for a route of Sutra's own: SutraCtx adds `dept` to J2's paths only, and /api/artifact/... (D500) is not one of them.
  const deptQ = () => { const c = root.SutraCtx; return c && typeof c.dept === "string" && c.dept !== "" ? "&dept=" + enc(c.dept) : ""; };

  function viewerHtml(o) {
    const RV = o.RV || root.ResultView, tree = o.tree === undefined ? (root.RunResult && root.RunResult.jsonTree) : o.tree;
    const head = '<div class="rvhead"><button type="button" class="rvback" data-shelfback="1">' + FILE_WORDS.back + "</button><b>" + escHtml(o.path) + "</b>" +
      '<a class="rvdl" href="' + escHtml(fileUrl("/api/artifact", o.name, o.run)) + '" download="' + escHtml(o.path.split("/").pop()) + '">' + FILE_WORDS.download + "</a>" +
      '<button type="button" class="rvback" data-shelfact="open">' + FILE_WORDS.open + '</button><button type="button" class="rvback" data-shelfact="folder">' + FILE_WORDS.folder + "</button></div>" +
      (o.msg ? '<p class="rvnote" data-shelfmsg="1" role="status">' + escHtml(o.msg) + "</p>" : "");          // what the server said when it would not open the file
    const note = t => '<p class="rvnote">' + escHtml(t) + "</p>";
    if (o.kind === "frame") {          // Markdown in the document reader, a page, a picture: /view in a frame that runs no script (sandbox="")
      return head + '<iframe class="rvframe" data-shelfframe="1" sandbox="" title="' + escHtml(o.path) + '" src="' + escHtml(fileUrl("/view", o.name, o.run)) + '"></iframe>';
    }
    if (o.kind === "download" || o.kind === "site") return head + note(FILE_WORDS.noPreview);
    if (o.loading) return head + note(FILE_WORDS.opening);
    if (o.failed || typeof o.text !== "string") return head + note(FILE_WORDS.cantShow);
    const part = o.all ? o.text : firstPart(o.text, o.max), whole = part.length === o.text.length;
    // a part of a JSON or CSV file is not one: it is drawn as text until the whole file is shown
    const kind = whole ? o.kind : (o.kind === "text" ? "text" : "code");
    return head + RV.fileBody(escHtml, {file: o.name}, kind, part, {tree: tree}) +
      (whole ? "" : '<p class="rvnote" data-shelfpart="1">' + escHtml(FILE_WORDS.showing(part.length, o.text.length)) + ' <button type="button" class="rvback" data-shelfall="1">' + FILE_WORDS.all + "</button></p>");
  }

  // the artifact the detail pane shows, from the page's own catalog (the page's `const CAT` is visible by bare name from a classic script)
  function artifactOf(pane) {
    try { return typeof CAT === "object" && CAT && pane ? (CAT.arts || []).find(a => a.id === pane.dataset.apane) || null : null; } catch (e) { return null; }      // eslint-disable-line no-undef
  }

  const V = {view: null};          // the open file: {host, box, o}

  function drawFile() {
    if (V.view && V.view.box.isConnected) V.view.box.innerHTML = viewerHtml(V.view.o);
  }

  function closeFile() {
    const v = V.view;
    V.view = null;
    if (!v) return;
    if (v.box.parentNode) v.box.parentNode.removeChild(v.box);
    Array.from(v.host.children).forEach(c => { if (c.dataset.shelfhid === "1") { c.hidden = false; delete c.dataset.shelfhid; } });
    if (v.host.getAttribute("data-shelfgrouped") === "program") {          // the recorded facts may have come while the file was open
      const art = artifactOf(v.host.closest(".agpane"));
      if (art) drawProgram(v.host, art);
    }
    const again = v.host.querySelector('[data-shelffile="' + (root.CSS && root.CSS.escape ? root.CSS.escape(v.o.path) : v.o.path) + '"]');
    if (again) again.focus();
  }

  function openFile(button) {
    const RV = root.ResultView, host = button.closest('[data-shelfhuman="files"]'), pane = button.closest(".agpane"), art = artifactOf(pane);
    const path = button.dataset.shelffile, name = fileName(art, path);
    if (!RV || !host || !art || !name) return false;
    closeFile();
    const box = doc().createElement("div");
    box.className = "rvpane";
    box.setAttribute("data-shelfviewer", path);
    Array.from(host.children).forEach(c => { if (!c.hidden) { c.hidden = true; c.dataset.shelfhid = "1"; } });          // the list stays in the page: Back shows it again
    host.appendChild(box);
    const kind = RV.viewerFor({file: name});
    const o = {path: path, name: name, run: art.run, kind: kind, text: null, all: false, loading: kind !== "frame" && kind !== "download" && kind !== "site", failed: false};
    V.view = {host: host, box: box, o: o};
    drawFile();
    if (o.loading) {
      root.fetch("/api/artifact?name=" + enc(name) + "&run=" + enc(art.run), {cache: "no-store"})
        .then(r => (r.ok ? r.text() : Promise.reject(r.status)))
        .then(text => { o.text = text; }, () => { o.failed = true; })
        .then(() => { o.loading = false; if (V.view && V.view.o === o) drawFile(); });
    }
    const back = box.querySelector("[data-shelfback]");
    if (back) back.focus();
    return true;
  }

  // Open file / Show in folder (D500): the server takes the file from the run's own list and decides what may be opened; its refusal is shown as it wrote it.
  // Only the line under the header changes: the file shown stays as it is (a frame is not loaded again, a long text keeps its place).
  function fileAct(action) {
    const v = V.view;
    if (!v || typeof root.fetch !== "function") return false;
    const o = v.o, url = action === "open" ? "/api/artifact/open" : "/api/artifact/folder";          // both named in full: the route-table contract test reads them here
    const say = words => {
      o.msg = words;
      if (!(V.view && V.view.o === o)) return;
      let line = v.box.querySelector("[data-shelfmsg]");
      const head = v.box.querySelector(".rvhead");
      if (words === "") { if (line) line.remove(); return; }
      if (!line && head) {
        line = doc().createElement("p");
        line.className = "rvnote";
        line.setAttribute("data-shelfmsg", "1");
        line.setAttribute("role", "status");
        head.insertAdjacentElement("afterend", line);
      }
      if (line) line.textContent = words;
    };
    root.fetch(url + "?x=1" + deptQ(), {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({name: o.name, run: o.run})})
      .then(r => r.json().catch(() => ({})))
      .then(a => say(a && a.ok === true ? "" : (a && typeof a.error === "string" && a.error !== "" && a.error !== "dept_required" ? a.error : FILE_WORDS.cantOpen)), () => say(FILE_WORDS.noAnswer));
    return true;
  }

  function onFileClick(e) {
    const t = e && e.target && typeof e.target.closest === "function" ? e.target : null;
    if (!t) return false;
    const file = t.closest("#pane-catalog [data-shelffile]");
    if (file) { e.preventDefault(); return openFile(file); }
    if (t.closest("#pane-catalog [data-shelfback]")) { e.preventDefault(); closeFile(); return true; }
    const act = t.closest("#pane-catalog [data-shelfact]");
    if (act) { e.preventDefault(); return fileAct(act.dataset.shelfact === "open" ? "open" : "folder"); }
    if (t.closest("#pane-catalog [data-shelfall]") && V.view) { e.preventDefault(); V.view.o.all = true; drawFile(); return true; }
    return false;
  }

  /* ---- a program's files, in groups ---- */
  // by the kind of file an extension is; a name is never looked at
  const CODE_EXT = new Set(["py", "js", "mjs", "cjs", "ts", "tsx", "jsx", "sh", "bash", "zsh", "rb", "go", "rs", "java", "kt", "swift", "c", "h", "cpp", "hpp", "cs", "php", "pl", "lua", "r", "sql", "css", "scss"]);
  const DOC_EXT = new Set(["md", "markdown", "txt", "rst", "html", "htm", "pdf", "docx", "doc"]);
  const DATA_EXT = new Set(["json", "jsonl", "csv", "tsv", "yaml", "yml", "toml", "ini", "cfg", "conf", "env", "xml", "plist", "properties", "lock"]);
  const extOf = p => { const m = /\.([A-Za-z0-9]+)$/.exec(String(p).split("/").pop()); return m ? m[1].toLowerCase() : ""; };
  const PROGRAM_WORDS = Object.freeze({scripts: "Scripts", documents: "Documents", data: "Data and settings", other: "Other files", entry: "entry script", test: "test script",
    code: "code", runsWith: "runs with", lastRun: "last real run", noRun: "This program has not been run for real yet.", given: "It was given",
    status: {passed: "passed", partial: "partial", failed: "failed", not_judged: "not judged", ran: "ran", "not run": "did not run"}, testPassed: "passed", testFailed: "failed"});

  function groupFiles(files, program) {
    const p = program && typeof program === "object" ? program : {};
    const entry = new Set(Array.isArray(p.entry) ? p.entry : []);
    const tests = new Map((Array.isArray(p.tests) ? p.tests : []).filter(t => t && typeof t.file === "string").map(t => [t.file, t]));
    const out = {scripts: [], documents: [], data: [], other: []};
    const rank = {entry: 0, test: 1, code: 2};
    (Array.isArray(files) ? files : []).forEach(f => {
      if (!f || !plainPath(f.path)) return;
      const ext = extOf(f.path);
      if (entry.has(f.path)) out.scripts.push({path: f.path, bytes: f.bytes, role: "entry"});                    // the run said so
      else if (tests.has(f.path)) out.scripts.push({path: f.path, bytes: f.bytes, role: "test", test: tests.get(f.path)});
      else if (CODE_EXT.has(ext)) out.scripts.push({path: f.path, bytes: f.bytes, role: "code"});
      else (DOC_EXT.has(ext) ? out.documents : DATA_EXT.has(ext) ? out.data : out.other).push({path: f.path, bytes: f.bytes});
    });
    out.scripts.sort((a, b) => rank[a.role] - rank[b.role]);          // a stable sort: the list's own order inside each role
    return out;
  }

  const when = iso => (root.RunResult && typeof root.RunResult.when === "function" ? root.RunResult.when(iso) : "") || (typeof iso === "string" ? iso.replace("T", " ") : "");

  function programHtml(artifact, opts) {
    const given = opts && opts.program !== undefined ? opts.program : artifact && artifact.program;
    const e = escHtml, p = given && typeof given === "object" ? given : {};
    const files = ((artifact && artifact.listing) || {}).files || [];
    const g = groupFiles(files, p), time = (opts && opts.when) || when;
    const button = f => '<button type="button" class="linkbtn mono" data-shelffile="' + e(f.path) + '">' + e(f.path) + "</button>";
    const size = f => (Number.isFinite(f.bytes) ? e(f.bytes) + " bytes" : "");
    const run = p.real_run && typeof p.real_run === "object" ? p.real_run : null;
    const command = Array.isArray(p.command) ? p.command.join(" ") : "";
    const said = {
      entry: () => [command ? PROGRAM_WORDS.runsWith + ' <span class="code">' + e(command) + "</span>" : "",
        run ? PROGRAM_WORDS.lastRun + ": " + e(PROGRAM_WORDS.status[run.status] || run.status || "") + (time(run.time) ? ", " + e(time(run.time)) : "") : ""].filter(Boolean).join(" \u00b7 "),
      test: f => [f.test.pass === true ? PROGRAM_WORDS.testPassed : PROGRAM_WORDS.testFailed, e(time(f.test.time)), e(f.test.evidence || "")].filter(Boolean).join(" \u00b7 "),
      code: f => size(f)};
    const script = f => '<li data-shelffilepath="' + e(f.path) + '" data-shelfrole="' + f.role + '"><span>' + button(f) +
      (f.role === "code" ? "" : ' <span class="empty">' + PROGRAM_WORDS[f.role] + "</span>") + '</span><span class="empty">' + said[f.role](f) + "</span></li>";
    const plain = f => '<li data-shelffilepath="' + e(f.path) + '"><span>' + button(f) + '</span><span class="empty">' + size(f) + "</span></li>";
    const block = (key, rows, draw, extra) => (rows.length || extra ? '<div class="ablk" data-shelfgroup="' + key + '"><h5>' + PROGRAM_WORDS[key] + " (" + rows.length + ")</h5>" +
      (rows.length ? '<ul class="ackl">' + rows.map(draw).join("") + "</ul>" : "") + (extra || "") + "</div>" : "");
    const again = run ? (p.folder ? '<p class="empty" data-shelfrerun="1">It ran in ' + (p.folder === "." ? "the project\u2019s own folder" : '<span class="code">' + e(p.folder) + "</span>") +
        (Array.isArray(p.given) && p.given.length ? ". " + PROGRAM_WORDS.given + ": " + p.given.map(n => '<span class="code">' + e(n) + "</span>").join(", ") + " (names only)" : "") +
        ". To run it again, run the same command there with the same settings, or ask the team for a new real run.</p>" : "")
      : (opts && opts.pending ? "" : '<p class="empty" data-shelfrerun="1">' + PROGRAM_WORDS.noRun + "</p>");
    return block("scripts", g.scripts, script, again) + block("documents", g.documents, plain) + block("data", g.data, plain) + block("other", g.other, plain);
  }

  // The page drew a program's flat list of files: draw the groups in its place. What the run recorded (the entry, the tests, the command) is
  // asked for here, when the detail is open, once for a run and type (GET /api/artifact/program, D500): the catalog's list carries only `is_program`.
  // Until the answer is here the files are grouped by their kind alone; a failed request leaves them so.
  const P = {facts: new Map(), asked: new Set()};
  const programKey = art => String(art.run) + "\n" + String(art.type);
  function drawProgram(host, art) {
    if (V.view && V.view.host === host) return false;          // a file is open in this pane: Back draws the groups (closeFile)
    host.innerHTML = programHtml(art, {program: P.facts.get(programKey(art)) || null, pending: !P.facts.has(programKey(art))});
    return true;
  }
  function askProgram(art) {
    const key = programKey(art);
    if (P.asked.has(key) || typeof root.fetch !== "function") return;
    P.asked.add(key);
    root.fetch("/api/artifact/program?run=" + enc(art.run) + "&type=" + enc(art.type) + deptQ(), {cache: "no-store"})
      .then(r => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(got => { P.facts.set(key, got && got.program && typeof got.program === "object" ? got.program : null); }, () => { P.facts.set(key, null); })
      .then(() => {
        const d = doc(), host = d && d.querySelector('#catbody [data-shelfhuman="files"][data-shelfgrouped="program"]');
        const shown = host ? artifactOf(host.closest(".agpane")) : null;
        if (shown && programKey(shown) === key) drawProgram(host, shown);
      });
  }
  function groupProgram() {
    const d = doc();
    const host = d && d.querySelector('#catbody [data-shelfhuman="files"]:not([data-shelfgrouped])');
    if (!host) return false;
    const art = artifactOf(host.closest(".agpane"));
    const program = !!(art && art.is_program && art.listing);          // the server tells a program from its form's own data
    host.setAttribute("data-shelfgrouped", program ? "program" : "1");          // looked at once, a program or not
    if (!program) return false;
    drawProgram(host, art);
    askProgram(art);
    return true;
  }

  function init() {
    const d = doc();
    if (S.started || !d || typeof d.addEventListener !== "function") return false;
    S.started = true;
    d.addEventListener("click", onClick);
    d.addEventListener("click", onFileClick);
    d.addEventListener("keydown", onKey);
    const pane = d.getElementById("pane-catalog");
    if (pane && typeof root.MutationObserver === "function") {
      new root.MutationObserver(() => { decorate(); groupProgram(); }).observe(pane, {childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"]});
    }
    decorate();
    groupProgram();
    return true;
  }

  const api = Object.freeze({init: init, onClick: onClick, onKey: onKey, onFileClick: onFileClick, decorate: decorate, step: step, fileName: fileName, firstPart: firstPart,
    viewerHtml: viewerHtml, groupFiles: groupFiles, programHtml: programHtml, PROGRAM_WORDS: PROGRAM_WORDS, PART: PART, FILE_WORDS: FILE_WORDS, state: () => ({started: S.started, file: V.view ? V.view.o.path : null}), BOX: BOX});
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.LibraryExt = api; init(); }
})(typeof self !== "undefined" ? self : this);
