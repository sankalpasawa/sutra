"use strict";
// The library page after the template library audit (D474). Everything is taken from the ported page itself (sutra_app/ui/pages/j2_ui.html), as the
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
  assert.equal(PAGE.split("Run templates are off for this team").length - 1, 2, "the note under the Use buttons, and the brief box's line");
  assert.equal(PAGE.split("\u201cStart from a run template\u201d in Settings").length - 1, 2);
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
  assert.ok(PAGE.includes('a.form === "agent" && a.listing ? "Program, " + plural((a.listing.files || []).length, "file") : plural((a.sections || []).length, "section")'));
});
