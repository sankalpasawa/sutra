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
