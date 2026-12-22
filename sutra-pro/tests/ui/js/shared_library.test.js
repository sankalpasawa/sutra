// The central library's line on the library page (D501): static/js/shared_library.js. Every name, address and time here is made up.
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

// ---- sharing one item (the page's E44) ----
const SEEN = {ok: true, kind: "template", key: "template/website/section/made-up-cafe-menu", name: "Made-up cafe menu", version: 2, digest: "d".repeat(64),
  files: [{path: "spec.json", bytes: 1234}], left_out: [], findings: [], refusal: "", already: null, branch: "share/template-made-up-cafe-menu-v2"};
const button = data => ({dataset: data});

test("a Share button names its item for the app, and marks this script did not make name nothing", () => {
  assert.deepEqual(SharedLibrary.refOf(button({share: "template", sharekey: "website/section/made-up-cafe-menu/v2"})),
    {kind: "template", artifact: "website", section: "section", slug: "made-up-cafe-menu", version: 2});
  assert.deepEqual(SharedLibrary.refOf(button({share: "run-template", sharekey: "made-up-cafe-site"})), {kind: "run-template", id: "made-up-cafe-site"});
  assert.deepEqual(SharedLibrary.refOf(button({share: "program", sharerun: "j2-19990101-040000", sharetype: "madeup07"})), {kind: "program", run: "j2-19990101-040000", type: "madeup07"});
  for (const bad of [{share: "template", sharekey: "website/section/x"}, {share: "template", sharekey: "website/../x/1"}, {share: "template", sharekey: "a/b/c/v0"}, {share: "template", sharekey: "a/b/c/2"},
    {share: "template", sharekey: "a/b/c/v1.5"}, {share: "run-template", sharekey: "../x"}, {share: "run-template"}, {share: "program", sharerun: "../x", sharetype: "a"},
    {share: "program", sharerun: "j2-1", sharetype: "a/b"}, {share: "constructor", sharekey: "x"}, {share: "made-up", sharekey: "x"}, {}]) {
    assert.equal(SharedLibrary.refOf(button(bad)), null, JSON.stringify(bad));
  }
  assert.equal(SharedLibrary.refOf(null), null);
});
test("the box first says it is checking, in the page's own box", () => {
  assert.equal(SharedLibrary.boxHtml({loading: true}),
    '<div class="startfrom sharebox" data-sharebox="1" role="group" aria-label="Share"><p class="empty" role="status">Checking what would be shared…</p></div>');
});
test("a clean item shows its name, version and files, says nothing is added without review, and offers the pull request", () => {
  const html = SharedLibrary.boxHtml({seen: SEEN});
  assert.ok(html.includes('<p><b>Made-up cafe menu</b> v2 <span class="empty">section template</span></p>'));
  assert.ok(html.includes('<h5>Files</h5><ul><li><span class="mono">spec.json</span> <span class="empty">1234 bytes</span></li></ul>'));
  assert.ok(html.includes("<p>Nothing is added to the shared library until the pull request is reviewed and merged.</p>"));
  assert.ok(html.includes('<button type="button" class="send" data-sharedo="send">Open a pull request</button> <button type="button" class="ghost" data-sharedo="cancel">Cancel</button>'));
  assert.ok(!html.includes("Left on this computer") && !html.includes("The cleaning check found"));
  assert.ok(SharedLibrary.boxHtml({seen: SEEN, sending: true}).includes('data-sharedo="send" disabled>Sending…</button>'));
});
test("a program lists what stays on this computer", () => {
  const html = SharedLibrary.boxHtml({seen: Object.assign({}, SEEN, {kind: "program", name: "made_up_digest", files: [{path: "files/tool.py", bytes: 10}], left_out: ["data.csv", "out.log"]})});
  assert.ok(html.includes('<h5>Left on this computer</h5><ul><li><span class="mono">data.csv</span></li><li><span class="mono">out.log</span></li></ul>'));
  assert.ok(html.includes('<span class="empty">program</span>'));
});
test("a refused item lists every finding by file and line, and offers no pull request", () => {
  const refused = Object.assign({}, SEEN, {ok: false, refusal: "spec.json, line 4: an email address",
    findings: [{file: "spec.json", line: 4, rule: "email", words: "an email address"}, {file: "", line: null, rule: "item-size", words: "the item is larger than 2 MB in all"}]});
  const html = SharedLibrary.boxHtml({seen: refused});
  assert.ok(html.includes('<h5>The cleaning check found</h5><ul><li><span class="mono">spec.json</span>, line 4: an email address</li><li>the item: the item is larger than 2 MB in all</li></ul>'));
  assert.ok(!html.includes('data-sharedo="send"') && html.includes('data-sharedo="cancel">Close</button>'));
});
test("an item that cannot be shared for another reason says why in the page's alert line", () => {
  const html = SharedLibrary.boxHtml({seen: {ok: false, refusal: "This is already in the shared library, as version 1.", findings: []}});
  assert.ok(html.includes('<p data-sf="note" role="alert">This is already in the shared library, as version 1.</p>') && !html.includes('data-sharedo="send"'));
  assert.ok(SharedLibrary.boxHtml({failed: "The app is not responding."}).includes('<p data-sf="note" role="alert">The app is not responding.</p>'));
});
test("after sending the box links the pull request, or says where the branch is, and that review comes first", () => {
  const done = SharedLibrary.boxHtml({seen: SEEN, done: {ok: true, branch: "share/template-made-up-cafe-menu-v2", pr: "https://github.com/made-up/library/pull/7", note: ""}});
  assert.ok(done.includes('The pull request is open: <a href="https://github.com/made-up/library/pull/7" target="_blank" rel="noopener noreferrer">https://github.com/made-up/library/pull/7</a>'));
  assert.ok(done.includes("Nothing is added to the shared library until the pull request is reviewed and merged.") && !done.includes('data-sharedo="send"'));
  const noPr = SharedLibrary.boxHtml({seen: SEEN, done: {ok: true, branch: "share/x-v1", pr: null, note: "The branch was pushed, but the pull request could not be opened."}});
  assert.ok(noPr.includes("<p>The branch was pushed, but the pull request could not be opened.</p>") && !noPr.includes("<a "));
  for (const bad of ["javascript:made_up()", "https://made-up.example/pull/1", "https://github.com/a/b\" onclick=\"x", 7]) {
    assert.ok(!SharedLibrary.boxHtml({seen: SEEN, done: {ok: true, pr: bad, note: ""}}).includes("<a "), String(bad));
  }
});
test("every word of the box that came from the wire is escaped", () => {
  const html = SharedLibrary.boxHtml({seen: {ok: false, kind: "program", name: "<b>x</b>", version: 1, files: [{path: '<img src=x onerror="m()">', bytes: 1}], left_out: ["<i>"],
    findings: [{file: "<u>", line: 1, words: "<script>made_up()</script>"}], refusal: "<s>"}});
  for (const raw of ["<b>x</b>", "<img", "<i>", "<u>", "<script>"]) assert.ok(!html.includes(raw), raw);
});
test("the script names its two share routes in full and sends the item's marks and the digest it showed, never a path", () => {
  const src = fs.readFileSync(path.join(ROOT, "static/js/shared_library.js"), "utf8");
  assert.ok(src.includes('post("/api/shared-library/share/check", ref)'));
  assert.ok(src.includes('post("/api/shared-library/share", Object.assign({}, x.ref, {digest: x.o.seen.digest}))'));
  const page = fs.readFileSync(path.join(ROOT, "pages/j2_ui.html"), "utf8");
  assert.equal((page.match(/data-share="(template|run-template|program)"[^>]* hidden>Share<\/button>/g) || []).length, 3, "the page draws the three buttons hidden (E44)");
  const css = fs.readFileSync(path.join(ROOT, "static/css/sutra-panel.css"), "utf8");
  assert.ok(css.includes("#pane-catalog [data-share][hidden]{display:none}") && css.includes("#pane-catalog .sharebox .sharewhat{"));
});
