// The central library's line on the library page (D484): static/js/shared_library.js. Every name, address and time here is made up.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..", "..", "..", "sutra_app", "ui");
const SharedLibrary = require(path.join(ROOT, "static/js/shared_library.js"));
const STATUS = {schema: "shared-library-status/1", connected: true, repo: "/made/up/shared.git", last_synced: "2026-12-03T11:20:05", last_ok: "2026-12-03T11:20:05",
  commit: "a".repeat(40), error: "", items: [], counts: {taken: 4, shared: 1, refused: 2}};

test("the time is the app's local stamp in words, and nothing for anything else", () => {
  assert.equal(SharedLibrary.when("2026-12-03T11:20:05"), "3 Dec 2026, 11:20");
  assert.equal(SharedLibrary.when("2026-01-31T00:00:00"), "31 Jan 2026, 00:00");
  for (const bad of ["", null, undefined, 7, "yesterday", "2026-13-01T10:00:00", {}]) assert.equal(SharedLibrary.when(bad), "", String(bad));
});
test("with no shared library set nothing is drawn", () => {
  for (const s of [null, undefined, {}, {connected: false, error: ""}, {connected: false}, "x"]) assert.equal(SharedLibrary.lineHtml(s, false), "");
});
test("a synced library says when, what it took, and offers Sync", () => {
  assert.equal(SharedLibrary.lineHtml(STATUS, false),
    '<span data-sharedwords="1">Shared library: synced 3 Dec 2026, 11:20. 4 taken, 1 to view, 2 not taken.</span> <button type="button" class="ghost" data-sharedsync="1">Sync</button>');
  const none = SharedLibrary.lineHtml(Object.assign({}, STATUS, {counts: {taken: 0, shared: 0, refused: 0}}), false);
  assert.ok(none.includes("synced 3 Dec 2026, 11:20.</span>"), "no counts when there is nothing to count");
  assert.ok(SharedLibrary.lineHtml(Object.assign({}, STATUS, {last_ok: null, last_synced: null}), false).includes("Shared library: not synced yet.</span>"));
});
test("while it syncs the button says so and cannot be pressed twice", () => {
  assert.ok(SharedLibrary.lineHtml(STATUS, true).endsWith('<button type="button" class="ghost" data-sharedsync="1" disabled>Syncing…</button>'));
});
test("a pull that failed shows the app's own words and the last good sync", () => {
  const html = SharedLibrary.lineHtml(Object.assign({}, STATUS, {error: "The shared library could not be reached. This computer may be offline."}), false);
  assert.ok(html.startsWith('<span data-sharedwords="1" role="status">Shared library: The shared library could not be reached. This computer may be offline. Last synced 3 Dec 2026, 11:20.</span>'));
  assert.ok(html.includes("data-sharedsync"), "Sync can be tried again");
});
test("an address the app will not use shows why and offers no Sync", () => {
  const html = SharedLibrary.lineHtml({connected: false, error: "The shared library's address holds a password.", counts: {}}, false);
  assert.equal(html, '<span data-sharedwords="1" role="status">Shared library: The shared library&#39;s address holds a password.</span>');
});
test("every word from the wire is escaped", () => {
  const html = SharedLibrary.lineHtml(Object.assign({}, STATUS, {error: '<img src=x onerror="made-up()">', counts: {taken: "<b>", shared: -1, refused: 1.5}}), false);
  assert.ok(html.includes("&lt;img src=x onerror=&quot;made-up()&quot;&gt;") && !html.includes("<img") && !html.includes("<b>"));
});
test("the script names its two routes in full, sends the team, and never a path or an address", () => {
  const src = fs.readFileSync(path.join(ROOT, "static/js/shared_library.js"), "utf8");
  assert.ok(src.includes('root.fetch("/api/shared-library" + deptQ(), {cache: "no-store"})'));
  assert.ok(src.includes('root.fetch("/api/shared-library/sync" + deptQ(), {method: "POST"})'));
  const ctx = require(path.join(ROOT, "static/js/sutra_ctx.js"));
  assert.equal(ctx.J2_PATHS.matches("/api/shared-library"), false, "not one of J2's paths: the script adds the team itself");
});
test("the library page loads the script, and the page has the place for the line (E43)", () => {
  const ext = fs.readFileSync(path.join(ROOT, "static/js/dept_ext.js"), "utf8");
  assert.ok(ext.includes('for (const name of ["start_from", "run_result", "library_ext", "shared_library"]) {'));
  const page = fs.readFileSync(path.join(ROOT, "pages/j2_ui.html"), "utf8");
  assert.equal(page.split('<span class="sharedlib" id="sharedlib" data-sharedlib="1" hidden></span>').length, 2);
  const css = fs.readFileSync(path.join(ROOT, "static/css/sutra-panel.css"), "utf8");
  assert.ok(css.includes("#pane-catalog .sharedlib{") && css.includes("#pane-catalog .sharedlib[hidden]{display:none}"));
  assert.ok(!fs.readFileSync(path.join(ROOT, "static/css/j2.css"), "utf8").includes("sharedlib"), "J2's sheet is not edited");
});
