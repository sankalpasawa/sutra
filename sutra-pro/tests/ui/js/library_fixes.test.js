"use strict";
// The library page after the template library audit (D475). Everything is taken from the ported page itself (sutra_app/ui/pages/j2_ui.html), as the
// browser runs it. Run with: node --test tests/ui/js/library_fixes.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "../../../sutra_app/ui");
const PAGE = fs.readFileSync(path.join(ROOT, "pages/j2_ui.html"), "utf8");
const line = from => { const i = PAGE.indexOf(from); assert.ok(i >= 0, `${from} is in the page`); return PAGE.slice(i, PAGE.indexOf("\n", i)); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const text = html => html.replace(/<[^>]*>/g, "");

// ---- E37 (bug 16): the badge of an artifact says how its run ended -------------------------------------------------
const badges = vm.createContext({esc});
vm.runInContext([line("const libBadge = "), line("const artBadge = "), "this.got = {libBadge, artBadge};"].join("\n"), badges);
const {libBadge, artBadge} = badges.got;

test("the badge of an artifact follows its run's outcome", () => {
  const words = {done: "done", done_with_open_items: "done with open items", stopped: "stopped", crashed: "crashed", "not recorded": "not recorded"};
  for (const [status, said] of Object.entries(words)) assert.equal(text(artBadge({mock: false, status})), said, status);
  assert.equal(text(artBadge({mock: false})), "not recorded");
  assert.equal(text(artBadge({mock: false, status: ""})), "not recorded");
  assert.equal(text(artBadge(null)), "not recorded");
});
test("no run that did not finish is called live", () => {
  for (const status of ["stopped", "crashed", "done_with_open_items", "not recorded", undefined]){
    const html = artBadge({mock: false, status});
    assert.ok(!/\blive\b/.test(text(html)), `${status}: the word`);
    assert.ok(!/class="libbadge live"/.test(html), `${status}: the green style is kept for a run that ended done`);
  }
  assert.equal(artBadge({mock: false, status: "done"}), '<span class="libbadge live">done</span>');
});
test("a practice run keeps mock, whatever its status", () => {
  for (const status of ["done", "stopped", "not recorded", undefined]) assert.equal(artBadge({mock: true, status}), libBadge(true));
  assert.equal(text(libBadge(true)), "mock");
});
test("a status the page has never seen is shown in plain words, escaped", () => {
  assert.equal(text(artBadge({mock: false, status: "made_up_state"})), "made up state");
  assert.equal(artBadge({mock: false, status: "<b>x</b>"}), '<span class="libbadge">&lt;b&gt;x&lt;/b&gt;</span>');
});
test("the Artifacts shelf draws its three badges with it and the other shelves keep theirs", () => {
  assert.equal(PAGE.split("artBadge(").length - 1, 3, "the row, the header and the Summary");
  assert.ok(PAGE.includes('artBadge(a), a === cur, a.highlight ? "run" : "")'), "the row");
  assert.ok(PAGE.includes("${esc(cur.date)} ${artBadge(cur)}</div>"), "the header");
  assert.ok(PAGE.includes('shelfRow("Run ended", artBadge(s))'), "the Summary");
  assert.ok(PAGE.includes("libBadge(t.mock), t === curRt"), "a run template still says live or mock");
});

// ---- E39 (bug 4): the Use buttons and the brief box's line while run templates are off -------------------------------
test("with run templates off the page names the switch in Settings, never a developer's setting", () => {
  assert.ok(!PAGE.includes("J2_RUN_TEMPLATES"), "the setting's name is not in the page");
  assert.equal(PAGE.split("A run no longer starts from a run template").length - 1, 2, "the note under the Use buttons, and the brief box's line");      // D795: no setting turns them on
  assert.equal(PAGE.split("\u201cStart from a run template\u201d in Settings").length - 1, 0);
  assert.ok(PAGE.includes('${t.enabled === false ? `<a class="ghost rtmain" data-rtuse="all" role="link" aria-disabled="true">Use this template</a>`'), "Use this template is drawn disabled");
  assert.ok(PAGE.includes("(t.enabled !== false && want.length ? `<a class=\"ghost\" data-rtuse=\"sel\" href="), "Use selected workflows too");
  assert.ok(PAGE.includes('if (use.getAttribute("aria-disabled") !== "true") rtUse(use.getAttribute("href"))'), "and a disabled one does nothing when it is pressed");
});

// ---- bug 5: the arrow keys of the library page's tabs (library_ext.js) -------------------------------------------------
const LibraryExt = require(path.join(ROOT, "static/js/library_ext.js"));
test("Left and Right go round the ends, Home and End to the first and the last, and no other key moves", () => {
  assert.deepEqual(["ArrowRight", "ArrowLeft", "Home", "End"].map(k => LibraryExt.step(k, 0, 3)), [1, 2, 0, 2]);
  assert.deepEqual(["ArrowRight", "ArrowLeft", "Home", "End"].map(k => LibraryExt.step(k, 2, 3)), [0, 1, 0, 2]);
  assert.equal(LibraryExt.step("ArrowRight", 0, 1), 0);
  for (const k of ["Tab", "Enter", " ", "ArrowDown", "ArrowUp", "a", "Escape", ""]) assert.equal(LibraryExt.step(k, 1, 3), -1, k);
  assert.equal(LibraryExt.step("ArrowRight", 0, 0), -1);
});
test("the script does nothing without a page (node), and the page's tabs are the two lists it looks for", () => {
  assert.equal(LibraryExt.init(), false);
  assert.equal(LibraryExt.onKey({target: null, key: "ArrowRight"}), false);
  assert.ok(PAGE.includes('<div class="libviews" role="tablist" aria-label="Shelf">'), "the three shelves");
  assert.ok(PAGE.includes('<div class="atabs" role="tablist">'), "an item's three views");
});

// ---- bug 15: a file of an artifact opens in the detail pane, by its kind (library_ext.js over result_view.js) -----------
const ResultView = require(path.join(ROOT, "static/js/result_view.js"));
const RunResult = require(path.join(ROOT, "static/js/run_result.js"));
const RUN = "j2-19990101-040000";
const view = (file, over = {}) => LibraryExt.viewerHtml(Object.assign({RV: ResultView, tree: RunResult.jsonTree, path: file, name: "made-up-program/" + file, run: RUN,
  kind: ResultView.viewerFor({file: "made-up-program/" + file}), text: null, all: false, loading: false, failed: false}, over));

test("the page draws each file of a folder artifact as a button that names it", () => {
  assert.ok(PAGE.includes('<li data-shelffilepath="${esc(f.path)}"><button type="button" class="linkbtn mono" data-shelffile="${esc(f.path)}">${esc(f.path)}</button>'));
});
test("a file's name in its run is the artifact's folder and the listed path, and nothing else", () => {
  assert.equal(LibraryExt.fileName({file: "made-up-program/"}, "src/main.py"), "made-up-program/src/main.py");
  assert.equal(LibraryExt.fileName({file: "made-up-program"}, "notes.md"), "made-up-program/notes.md");
  for (const bad of ["../secret.txt", "/etc/hosts", "a/../../b", "", "a//b", "./a", "a\\b", null, undefined, 7]) assert.equal(LibraryExt.fileName({file: "made-up-program/"}, bad), "", String(bad));
  for (const folder of ["", "/abs/", "../up/", null, undefined]) assert.equal(LibraryExt.fileName({file: folder}, "a.txt"), "", String(folder));
});
test("every viewer has All files, the file's name and the Files tab's Download link", () => {
  const html = view("main.py", {text: "print(1)\n"});
  assert.match(html, /^<div class="rvhead"><button type="button" class="rvback" data-shelfback="1">All files<\/button><b>main\.py<\/b>/);
  assert.ok(html.includes(`<a class="rvdl" href="/api/artifact?name=made-up-program%2Fmain.py&amp;run=${RUN}" download="main.py">Download</a>`));
});
test("every viewer has Open file and Show in folder, and shows what the server said when it would not open the file (D500)", () => {
  for (const [file, over] of [["main.py", {text: "print(1)\n"}], ["notes.md", {kind: "frame"}], ["pack.zip", {kind: "download"}], ["big.txt", {loading: true}], ["gone.txt", {failed: true}]]) {
    const html = view(file, over);
    assert.ok(html.includes('<button type="button" class="rvback" data-shelfact="open">Open file</button><button type="button" class="rvback" data-shelfact="folder">Show in folder</button></div>'), file);
    assert.ok(!html.includes("data-shelfmsg"), "no line until the server has said something: " + file);
  }
  const said = view("main.py", {text: "print(1)\n", msg: 'This kind of file is <not> opened from here. Use "Show in folder".'});
  assert.ok(said.includes('</div><p class="rvnote" data-shelfmsg="1" role="status">This kind of file is &lt;not&gt; opened from here. Use &quot;Show in folder&quot;.</p>'));
});
test("the two buttons post the file's name and its run, never a path, to Sutra's own routes with the team (D500)", () => {
  const src = fs.readFileSync(path.join(ROOT, "static/js/library_ext.js"), "utf8");
  assert.ok(src.includes('url = action === "open" ? "/api/artifact/open" : "/api/artifact/folder";'));
  assert.ok(src.includes('root.fetch(url + "?x=1" + deptQ(), {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({name: o.name, run: o.run})})'));
  assert.ok(!/JSON\.stringify\(\{[^}]*path/.test(src), "no path is sent");
});
test("code is shown in monospace with line numbers, other text as it is", () => {
  assert.ok(view("main.py", {text: "import os\nprint(os.name)\n"}).includes('<div class="rvcode"><code>import os</code><code>print(os.name)</code></div>'));
  assert.ok(view("notes.txt", {text: "a < b\n"}).includes('<pre class="rvtext">a &lt; b\n</pre>'));
  assert.ok(view("settings.yaml", {text: "a: 1\n"}).includes('<div class="rvcode"><code>a: 1</code></div>'));
});
test("JSON is the folding tree, also when it is a list of rows", () => {
  const html = view("data.json", {text: '{"name": "made-up", "rows": [{"a": 1}, {"a": 2}]}'});
  assert.ok(html.includes('<div class="rvjson"><details class="rvj" open><summary>{2 keys}</summary>'));
  assert.ok(html.includes('<span class="rvj-key">name</span>: <span class="rvj-string">&quot;made-up&quot;</span>'));
  assert.ok(view("rows.json", {text: '[{"a": 1}, {"a": 2}]'}).includes('<div class="rvjson"><details class="rvj" open><summary>[2 items]</summary>'));
  assert.ok(view("broken.json", {text: "{not json"}).includes('<div class="rvcode"><code>{not json</code></div>'), "JSON that does not parse is shown as text");
});
test("CSV is a table", () => {
  assert.ok(view("table.csv", {text: "name,count\nfirst,1\n"}).includes("<thead><tr><th>name</th><th>count</th></tr></thead><tbody><tr><td>first</td><td>1</td></tr></tbody>"));
});
test("Markdown, a page and a picture open in a frame that runs no script, from the Files tab's /view", () => {
  for (const file of ["notes.md", "page.html", "picture.png", "drawing.svg"]){
    const html = view(file);
    assert.ok(html.includes(`<iframe class="rvframe" data-shelfframe="1" sandbox="" title="${file}" src="/view?name=made-up-program%2F${file}&amp;run=${RUN}"></iframe>`), file);
    assert.doesNotMatch(html, /allow-scripts/, file);
  }
});
test("a long text shows its first part and Show all; Show all draws the whole of it", () => {
  const text = Array.from({length: 40000}, (_, n) => "line " + n).join("\n");          // about 430,000 characters
  const first = view("big.txt", {text});
  assert.ok(text.length > 4 * LibraryExt.PART);
  assert.match(first, /<p class="rvnote" data-shelfpart="1">Showing the first 100 KB of 4\d\d KB\. <button type="button" class="rvback" data-shelfall="1">Show all<\/button><\/p>$/);
  assert.ok(!first.includes("line 39999") && first.includes("line 0\n"));
  assert.ok(first.length < 2 * LibraryExt.PART, "the first part is drawn, not the whole file");
  const all = view("big.txt", {text, all: true});
  assert.ok(all.includes("line 39999") && !all.includes("data-shelfall"));
  assert.equal(LibraryExt.firstPart("short", 100), "short");
  assert.equal(LibraryExt.firstPart("ab\ncd\nef", 6), "ab\ncd");          // cut at the end of a line
  const bigJson = "[" + Array.from({length: 30000}, (_, n) => `{"n": ${n}}`).join(",\n") + "]";
  assert.ok(view("big.json", {text: bigJson}).includes('<div class="rvcode">'), "a part of a JSON file is text, not a tree");
  assert.ok(view("big.json", {text: bigJson, all: true}).includes('<div class="rvjson">'), "the whole of it is the tree");
});
test("a file that is still opening, could not be read, or has no preview says so", () => {
  assert.ok(view("main.py", {loading: true}).includes('<p class="rvnote">Opening\u2026</p>'));
  assert.ok(view("main.py", {failed: true}).includes("<p class=\"rvnote\">This file can&#39;t be shown here (it may be over 2 MB).</p>"));
  assert.ok(view("tool.bin").includes('<p class="rvnote">No preview for this kind of file.</p>'));
});
test("a file name is escaped wherever it is drawn", () => {
  const html = LibraryExt.viewerHtml({RV: ResultView, tree: RunResult.jsonTree, path: '<b>"x".txt', name: 'made-up-program/<b>"x".txt', run: RUN, kind: "text", text: "ok"});
  assert.ok(!html.includes("<b>\"x\"") && html.includes("&lt;b&gt;&quot;x&quot;.txt"));
});
test("a program's row says Program and its number of files; any other row keeps its sections", () => {
  assert.ok(PAGE.includes('a.is_program && a.listing ? "Program, " + plural((a.listing.files || []).length, "file") : plural((a.sections || []).length, "section")'));
});

// ---- a program's scripts: grouped by what the run recorded, then by the kind of file (library_ext.js) --------------------
const FILES = ["main.py", "test_main.py", "start_here.py", "checks.py", "lib/helper.js", "notes.md", "SAFETY.txt", "data.json", "settings.yaml", "table.csv", "picture.png", "Makefile"]
  .map((path, n) => ({path, bytes: 100 + n}));
const PROGRAM = {entry: ["start_here.py"], entry_from: "real run", command: ["python3", "start_here.py", "--out", "result.json"], folder: "/made/up/folder", given: ["MADE_UP_KEY_FILE", "MADE_UP_MODE"],
  real_run: {id: "rr-W-5-1", workflow: "W-5", ran: true, exit: 0, status: "partial", time: "1999-01-01T05:00:00"}, real_runs: 2,
  tests: [{file: "checks.py", pass: true, time: "1999-01-01T04:30:00", evidence: "python3 checks.py exited 0 in the sandbox (OK)"}], test_runner: null};
const paths = rows => rows.map(r => r.path);

test("the entry script and the test script are the ones the run recorded, whatever the files are called", () => {
  const g = LibraryExt.groupFiles(FILES, PROGRAM);
  assert.deepEqual(g.scripts.map(f => [f.path, f.role]), [["start_here.py", "entry"], ["checks.py", "test"], ["main.py", "code"], ["test_main.py", "code"], ["lib/helper.js", "code"]]);
  assert.equal(g.scripts[1].test.pass, true);
});
test("a file called main or test_ is plain code when the run recorded nothing about it", () => {
  const g = LibraryExt.groupFiles(FILES, {entry: [], tests: []});
  assert.ok(g.scripts.every(f => f.role === "code"), "no entry and no test without a record");
  assert.deepEqual(paths(g.scripts), ["main.py", "test_main.py", "start_here.py", "checks.py", "lib/helper.js"]);
  assert.deepEqual(LibraryExt.groupFiles(FILES, null).scripts.map(f => f.role), ["code", "code", "code", "code", "code"]);
});
test("a recorded entry that is not code by its extension is still the entry; a recorded file that is not in the list is not drawn", () => {
  const g = LibraryExt.groupFiles(FILES, {entry: ["Makefile", "gone.py"], tests: [{file: "data.json", pass: false}, {file: "also-gone.py", pass: true}]});
  assert.deepEqual(g.scripts.slice(0, 2).map(f => [f.path, f.role]), [["Makefile", "entry"], ["data.json", "test"]]);
  assert.ok(!JSON.stringify(g).includes("gone.py"));
});
test("the rest is grouped by the kind of file: documents, data and settings, other", () => {
  const g = LibraryExt.groupFiles(FILES, PROGRAM);
  assert.deepEqual(paths(g.documents), ["notes.md", "SAFETY.txt"]);
  assert.deepEqual(paths(g.data), ["data.json", "settings.yaml", "table.csv"]);
  assert.deepEqual(paths(g.other), ["picture.png", "Makefile"]);
  const total = g.scripts.length + g.documents.length + g.data.length + g.other.length;
  assert.equal(total, FILES.length, "every file is in exactly one group");
});
test("the same names with other extensions move groups: the extension decides, not the name", () => {
  const g = LibraryExt.groupFiles([{path: "main.md"}, {path: "test_main.json"}, {path: "notes.py"}, {path: "README"}], null);
  assert.deepEqual([paths(g.scripts), paths(g.documents), paths(g.data), paths(g.other)], [["notes.py"], ["main.md"], ["test_main.json"], ["README"]]);
});
test("a path that is not a plain one is left out", () => {
  const g = LibraryExt.groupFiles([{path: "../x.py"}, {path: "/abs.py"}, {path: ""}, null, {path: "ok.py"}], null);
  assert.deepEqual(paths(g.scripts), ["ok.py"]);
});
test("Scripts comes first: the entry with its command and its last real run, the test with its result, then other code", () => {
  const html = LibraryExt.programHtml({form: "agent", listing: {files: FILES}, program: PROGRAM}, {when: iso => "on " + iso.slice(0, 10)});
  assert.ok(html.startsWith('<div class="ablk" data-shelfgroup="scripts"><h5>Scripts (5)</h5>'));
  assert.ok(html.includes('data-shelfrole="entry"><span><button type="button" class="linkbtn mono" data-shelffile="start_here.py">start_here.py</button> <span class="empty">entry script</span></span>' +
    '<span class="empty">runs with <span class="code">python3 start_here.py --out result.json</span> \u00b7 last real run: partial, on 1999-01-01</span></li>'));
  assert.ok(html.includes('data-shelfrole="test"><span><button type="button" class="linkbtn mono" data-shelffile="checks.py">checks.py</button> <span class="empty">test script</span></span>' +
    '<span class="empty">passed \u00b7 on 1999-01-01 \u00b7 python3 checks.py exited 0 in the sandbox (OK)</span></li>'));
  assert.ok(html.includes('data-shelfrole="code"><span><button type="button" class="linkbtn mono" data-shelffile="main.py">main.py</button></span><span class="empty">100 bytes</span></li>'));
  const order = ["scripts", "documents", "data", "other"].map(k => html.indexOf('data-shelfgroup="' + k + '"'));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(order.every(i => i >= 0));
  assert.ok(html.includes("<h5>Documents (2)</h5>") && html.includes("<h5>Data and settings (3)</h5>") && html.includes("<h5>Other files (2)</h5>"));
});
test("how to run it again names the folder and what it was given, by name only", () => {
  const html = LibraryExt.programHtml({form: "agent", listing: {files: FILES}, program: PROGRAM});
  assert.ok(html.includes('<p class="empty" data-shelfrerun="1">It ran in <span class="code">/made/up/folder</span>. It was given: <span class="code">MADE_UP_KEY_FILE</span>, <span class="code">MADE_UP_MODE</span> (names only). ' +
    "To run it again, run the same command there with the same settings, or ask the team for a new real run.</p>"));
});
test("a program that was never run for real says so, and a failed test says failed", () => {
  const html = LibraryExt.programHtml({form: "agent", listing: {files: FILES}, program: {entry: [], tests: [{file: "checks.py", pass: false, time: null, evidence: "exited 1"}], real_run: null}});
  assert.ok(html.includes('<p class="empty" data-shelfrerun="1">This program has not been run for real yet.</p>'));
  assert.ok(html.includes('<span class="empty">failed \u00b7 exited 1</span>'));
  assert.ok(!html.includes("entry script"));
});
test("every file of every group is a button the viewer opens, and its name is escaped", () => {
  const html = LibraryExt.programHtml({form: "agent", listing: {files: FILES.concat([{path: 'x"<b>.py', bytes: 1}])}, program: PROGRAM});
  assert.equal(html.split('data-shelffile="').length - 1, FILES.length + 1);
  assert.equal(html.split("data-shelffilepath=").length - 1, FILES.length + 1);
  assert.ok(html.includes('data-shelffile="x&quot;&lt;b&gt;.py">x&quot;&lt;b&gt;.py</button>') && !html.includes('x"<b>'));
});
test("no group with nothing in it is drawn", () => {
  const html = LibraryExt.programHtml({form: "agent", listing: {files: [{path: "only.py", bytes: 1}]}, program: null});
  assert.ok(!html.includes("Documents") && !html.includes("Data and settings") && !html.includes("Other files") && html.includes("<h5>Scripts (1)</h5>"));
});

// ---- the Workflow outputs shelf with nothing on it says why (E36b) ----------------------------------------------------
test("an empty Workflow outputs shelf says why nothing is shown; a search with no match says that instead", () => {
  assert.ok(PAGE.includes("No workflow output is kept here yet. An output is added when its workflow\u2019s checks pass, in a run started with this version of the app or a later one. Work from earlier runs is on the Artifacts shelf."));
  assert.equal(PAGE.split("(CAT.outs || []).length ? '<p class=\"empty\">Nothing matches your search or filter.</p>'").length - 1, 2, "the list and the pane");
  assert.ok(!PAGE.includes("Nothing yet. Each workflow output that passes its checks is kept here"));
});

test("the folder a program ran in is shown as the server gives it: relative to the project, and the project's own folder in words (D500)", () => {
  const at = folder => LibraryExt.programHtml({form: "agent", listing: {files: FILES}, program: Object.assign({}, PROGRAM, {folder: folder, given: []})});
  assert.ok(at("work/out").includes('It ran in <span class="code">work/out</span>. To run it again'));
  assert.ok(at("~/made-up-demo/out").includes('<span class="code">~/made-up-demo/out</span>'));
  assert.ok(at(".").includes("It ran in the project\u2019s own folder. To run it again"));
});

// ---- a program's recorded facts are asked for when its detail opens, not carried by the list (D500) -----------------------
test("until the recorded facts are here a program's files are grouped by their kind alone, and nothing is said about a real run", () => {
  const art = {is_program: true, listing: {files: FILES}};
  const html = LibraryExt.programHtml(art, {program: null, pending: true});
  assert.ok(html.includes("<h5>Scripts (5)</h5>") && !html.includes('data-shelfrole="entry"') && !html.includes('data-shelfrole="test"'));
  assert.ok(!html.includes("data-shelfrerun"), "it does not say the program was never run before it knows");
  const known = LibraryExt.programHtml(art, {program: PROGRAM, pending: false});
  assert.ok(known.includes('data-shelfrole="entry"') && known.includes("It ran in"));
  assert.ok(LibraryExt.programHtml(art, {program: null, pending: false}).includes("This program has not been run for real yet."));
});
test("the script asks for the facts by run and type, and the page's row reads the flag", () => {
  const src = fs.readFileSync(path.join(ROOT, "static/js/library_ext.js"), "utf8");
  assert.ok(src.includes('root.fetch("/api/artifact/program?run=" + enc(art.run) + "&type=" + enc(art.type) + deptQ(), {cache: "no-store"})'));
  // the team goes with it: SutraCtx adds `dept` to J2's paths only, and the engine refuses a request that names no team
  assert.ok(src.includes('const deptQ = () => { const c = root.SutraCtx; return c && typeof c.dept === "string" && c.dept !== "" ? "&dept=" + enc(c.dept) : ""; };'));
  const ctx = require(path.join(ROOT, "static/js/sutra_ctx.js"));
  assert.equal((ctx.J2_PATHS || ctx.SutraCtx && ctx.SutraCtx.J2_PATHS).matches("/api/artifact/program"), false, "not one of J2's paths: nothing adds the team for us");
  assert.ok(PAGE.includes('a.is_program && a.listing ? "Program, "') && !PAGE.includes("a.program &&"));
});
