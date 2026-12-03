"use strict";
// RunResult (sutra_app/ui/static/js/run_result.js), P49 / D464: the Result tab of a run that ran for real. The pure core: which run is
// shown, the one line about the folder, the viewer by the file's own kind, tables, the JSON tree and the pane's HTML in every state.
// Every record here is made up.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const STATIC = path.resolve(__dirname, "../../../sutra_app/ui/static");
const RR = require(path.join(STATIC, "js/run_result.js"));
const RV = require(path.join(STATIC, "js/result_view.js"));
const esc = x => String(x ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const main = (p, extra) => ({path: p, exists: true, size: 100, text: true, copied: true, copy: "run_output/rr-W-1-1/result/" + p, lines: 3, ...extra});
const rec = extra => ({schema: "run-output/1", receipt: "rr-W-1-1", workflow: "W-1", command: ["python3", "tool.py"], folder: "/made-up/work",
  folder_shown: "~/made-up/work", started_at: "2026-01-02T03:04:01", ended_at: "2026-01-02T03:04:05", exit: 0, timed_out: false, status: "passed",
  files: {created: [{path: "notes.md"}], changed: [], deleted: []}, files_truncated: false, results: ["notes.md"], main_result: main("notes.md"),
  stdout: {tail: "done", lines_total: 1, truncated: false}, stderr: {tail: "", lines_total: 0, truncated: false},
  summary: {text: "A made-up summary.\nSecond line.", by: "audit"}, ...extra});
const row = {id: "rr-W-1-1", run_output: "run_output/rr-W-1-1.json", t: "2026-01-02T03:04:05", exit: 0, result: "notes.md"};
const pane = (r, more) => RR.html({rec: r, row, list: [row], runQ: "&run=r1&dept=web", files: ["tool/tool.py"], ...more}, esc, RV.table);
const part = (text, extra) => ({text, from: 0, to: text.length, shown: text.length, eof: true, loading: false, ...extra});

test("the rows with a record, oldest first; the latest is shown unless an earlier one is picked", () => {
  const a = {id: "rr-W-1-1", run_output: "run_output/rr-W-1-1.json", t: "2026-01-02T00:00:00"};
  const b = {id: "rr-W-1-2", run_output: "run_output/rr-W-1-2.json", t: "2026-01-03T00:00:00"};
  const list = RR.runsOf([b, {workflow: "W-9"}, a, {id: "x", run_output: "run_output/rr-other-1.json"}, {id: "rr-W-1-9", run_output: "run_output/../x.json"}, null]);
  assert.deepEqual(list, [a, b]);
  assert.equal(RR.pickRun(list, ""), b);
  assert.equal(RR.pickRun(list, "rr-W-1-1"), a);
  assert.equal(RR.pickRun(list, "rr-gone-1"), b);
  assert.equal(RR.pickRun([], ""), null);
  assert.deepEqual(RR.runsOf(null), []);
});

test("a recorded time in plain words", () => {
  assert.equal(RR.when("2026-11-27T05:20:07"), "27 Nov 2026, 05:20");
  assert.equal(RR.when("2026-01-02T03:04:05"), "2 Jan 2026, 03:04");
  for (const bad of ["", null, "yesterday", "2026-13-01T00:00:00"]) assert.equal(RR.when(bad), "");
});

test("one plain line from created, changed and deleted", () => {
  const f = (c, ch, d, cut) => ({files: {created: Array(c).fill({}), changed: Array(ch).fill({}), deleted: Array(d).fill({})}, files_truncated: !!cut});
  assert.equal(RR.changeLine(f(1, 0, 0)), "1 file created, nothing else changed");
  assert.equal(RR.changeLine(f(0, 1, 0)), "1 file changed, nothing else changed");
  assert.equal(RR.changeLine(f(3, 2, 0)), "3 files created, 2 files changed");
  assert.equal(RR.changeLine(f(1, 1, 4)), "1 file created, 1 file changed, 4 files deleted");
  assert.equal(RR.changeLine(f(0, 0, 0)), "nothing in the folder changed");
  assert.equal(RR.changeLine(f(1200, 0, 0, true)), "1,200 files created, nothing else changed (the list is cut short)");
  assert.equal(RR.changeLine({}), "nothing in the folder changed");
});

test("the viewer follows the file's own kind, never an output type or a name", () => {
  const v = (p, extra) => RR.viewer(main(p, extra));
  assert.equal(v("digest.md"), "doc");
  assert.equal(v("anything-at-all.MD"), "doc");
  assert.equal(v("page.html"), "page");
  assert.equal(v("page.htm"), "page");
  assert.equal(v("drawing.svg"), "image");
  assert.equal(v("chart.png", {text: false}), "picture");
  assert.equal(v("photo.JPEG", {text: false}), "picture");
  assert.equal(v("rows.csv"), "table");
  assert.equal(v("rows.tsv"), "table");
  assert.equal(v("data.json"), "json");
  assert.equal(v("run.log"), "log");
  assert.equal(v("title.txt"), "text");
  assert.equal(v("noext"), "text");
  assert.equal(v("script.py"), "text");
  assert.equal(v("data.bin", {text: false}), "none");
  assert.equal(v("big.csv", {copied: false, copy: null}), "none", "over 5 MB: not copied, nothing to show");
  assert.equal(RR.viewer(null), "none");
  assert.equal(v("huge.md", {size: RR.RENDER_CAP + 1}), "text", "a document over 1 MB is read as text, in parts");
  assert.equal(v("huge.html", {size: RR.RENDER_CAP + 1}), "text");
});

test("a real-data dry run is labelled: it read the real data and sent nothing (D502)", () => {
  assert.match(pane(rec({dry_run: true})), /^<section class="rvcard"><p class="rvkick">Dry run, nothing sent: Your result<\/p><h2>notes\.md<\/h2>/);
  assert.match(pane(rec({dry_run: true, status: "failed", exit: 1})), /<p class="rvkick">Dry run, nothing sent: Ran, but it failed<\/p>/);
  assert.match(pane(rec({dry_run: "yes"})), /<p class="rvkick">Your result<\/p>/, "only the record's own true");
});
test("a passed run with a Markdown result: the card, the summary, the document reader in a frame, the folds", () => {
  const html = pane(rec());
  assert.match(html, /^<section class="rvcard"><p class="rvkick">Your result<\/p><h2>notes\.md<\/h2>/);
  assert.match(html, /<p class="rvnote">In ~\/made-up\/work · 1 file created, nothing else changed · 2 Jan 2026, 03:04<\/p>/);
  assert.match(html, /<button type="button" data-rvact="open">Open file<\/button><button type="button" data-rvact="folder">Show in folder<\/button>/);
  assert.match(html, /<a class="rvbtn" href="\/api\/run-output\/result\?download=1&amp;id=rr-W-1-1&amp;run=r1&amp;dept=web" download="notes\.md">Download<\/a>/);
  assert.match(html, /<section class="rvsum2"><p class="rvstatus">Status: passed<\/p><p>A made-up summary\.<\/p><p>Second line\.<\/p><small>Summary written by Audit, who read the result\.<\/small>/);
  assert.match(html, /<iframe class="rvframe" title="notes\.md" sandbox="allow-scripts" src="\/api\/run-output\/view\?id=rr-W-1-1&amp;run=r1&amp;dept=web"><\/iframe>/);
  assert.match(html, /<details class="rvmore" data-key="rv-printed"><summary>/, "folded: no open attribute");
  assert.match(html, /<details class="rvmore" data-key="rv-made"><summary><b>How it was made<\/b><span>1 file built, checked by Audit, ran for 4 seconds<\/span>/);
  assert.match(html, /data-view="file:tool\/tool\.py"/);
  assert.doesNotMatch(html, /rv-older|rvfail|undefined/);
  const order = ["rvcard", "rvsum2", "rvframe", "rv-printed", "rv-made"].map(k => html.indexOf(k));
  assert.deepEqual(order, order.slice().sort((a, b) => a - b), "card, summary, file, What the script printed, How it was made");
});

test("HTML is a page in a frame that runs no script; an SVG too; a picture is an image", () => {
  assert.match(pane(rec({main_result: main("page.html")})), /<iframe class="rvframe" title="page\.html" sandbox="" src="\/api\/run-output\/view\?id=rr-W-1-1/);
  assert.match(pane(rec({main_result: main("drawing.svg")})), /<iframe class="rvframe" title="drawing\.svg" sandbox="" /);
  const pic = pane(rec({main_result: main("chart.png", {text: false})}));
  assert.match(pic, /<div class="rvpic"><img alt="chart\.png" src="\/api\/run-output\/result\?id=rr-W-1-1&amp;run=r1&amp;dept=web"><\/div>/);
  assert.doesNotMatch(pic, /<iframe/);
});

test("other text is monospace; a file name with markup in it is escaped", () => {
  const html = pane(rec({main_result: main("title.txt")}), {part: part("Example <b>Domain</b>\n")});
  assert.match(html, /<pre class="rvtext">Example &lt;b&gt;Domain&lt;\/b&gt;\n<\/pre>/);
  assert.doesNotMatch(html, /data-rvmore/, "all of it is shown: no Show more");
  assert.match(pane(rec({main_result: main('a"<i>.txt')}), {part: part("x")}), /<h2>a&quot;&lt;i&gt;\.txt<\/h2>/);
  assert.match(pane(rec({main_result: main("title.txt")}), {part: {text: "", loading: true}}), /Opening…/);
});

test("a large text result shows its first part, with Show more, Show all and Download; never all at once", () => {
  const first = "x".repeat(1000);
  const html = pane(rec({main_result: main("big.txt", {size: 3000000})}), {part: part(first, {eof: false})});
  assert.match(html, /<button type="button" data-rvmore="next">Show more<\/button><button type="button" data-rvmore="all">Show all<\/button>/);
  assert.match(html, /The first part: 1,000 bytes of 3,000,000 bytes/);
  assert.match(html, /download="big\.txt">Download/);
  assert.ok(html.length < 5000, "only the part that was loaded is in the page");
});

test("a result over 5 MB was not copied: the card says where it is, no viewer, no Download", () => {
  const html = pane(rec({main_result: main("huge.csv", {size: 9000000, copied: false, copy: null, text: null})}));
  assert.match(html, /This file is larger than 5 MB, so it is not shown here\. It is in your folder\./);
  assert.match(html, /data-rvact="open"/);
  assert.match(html, /data-rvact="folder"/);
  assert.doesNotMatch(html, /download=|<iframe|rvtable/);
});

test("a CSV is a table: the row count of the whole file, sort by a column, a search box", () => {
  const text = "name,amount\n" + Array.from({length: 2000}, (_, i) => `made-up ${i},${(i * 7) % 100}`).join("\n") + "\n";
  const m = {rec: rec({main_result: main("rows.csv", {lines: 5001, size: 90000})}), row, list: [row], runQ: "", files: []};
  const cut = text.slice(0, text.length - 5);      // the part ends inside a row
  const html = RR.html({...m, part: part(cut, {eof: false})}, esc, RV.table);
  assert.match(html, /<input type="search" class="rvq" data-rvq placeholder="Search the rows shown"/);
  assert.match(html, /<span class="rvnote" data-rvcount>5,000 rows in the file; the first 500 rows shown<\/span><span class="rvnote rvcover">Sorting and search cover the first 1,000 of 5,000 rows<\/span>/,
    "1,000 rows are loaded: the table says what its sort and search cover");
  assert.equal((html.match(/<tr><td>/g) || []).length, 500, "500 rows drawn, not thousands");
  assert.match(html, /<th aria-sort="none"><button type="button" data-rvsort="1">amount<\/button><\/th>/);
  assert.doesNotMatch(html, /made-up 1999,/, "the half row at the end of the part is left for the next part");
  assert.match(html, /data-rvmore="next"/);
  const sorted = RR.html({...m, part: part(text), sort: {col: 1, dir: "desc"}}, esc, RV.table);
  assert.match(sorted, /<th aria-sort="descending"><button type="button" data-rvsort="1">amount ↓<\/button>/);
  assert.match(sorted, /<tbody><tr><td>made-up 57<\/td><td>99<\/td><\/tr>/, "numbers sort as numbers, ties keep the file's order");
  assert.match(sorted, /2,000 rows in the file; the first 500 rows shown<\/span><span class="rvnote rvcover">Sorting and search cover the first 1,000 of 2,000 rows<\/span>/);
  const small = RR.html({...m, rec: rec({main_result: main("rows.csv", {lines: 4})}), part: part("a,b\n1,2\n3,4\n5,6\n")}, esc, RV.table);
  assert.match(small, /3 rows in the file<\/span><\/div>/, "every row is loaded: nothing to say");
  assert.doesNotMatch(small, /rvcover/);
});

test("sortRows: numbers as numbers, words as words, both directions, the file's order on a tie", () => {
  const t = {head: ["k", "v"], rows: [["b", "10"], ["a", "9"], ["c", "1,200"], ["d", ""], ["e", "9"]]};
  assert.deepEqual(RR.sortRows(t, {col: 1, dir: "asc"}).map(r => r[0]), ["d", "a", "e", "b", "c"]);
  assert.deepEqual(RR.sortRows(t, {col: 1, dir: "desc"}).map(r => r[0]), ["c", "b", "a", "e", "d"]);
  assert.deepEqual(RR.sortRows(t, {col: 0, dir: "desc"}).map(r => r[0]), ["e", "d", "c", "b", "a"]);
  assert.deepEqual(RR.sortRows(t, {}), t.rows);
  assert.deepEqual(RR.sortRows(null, {col: 0}), []);
});

test("JSON is shown as a tree that folds; a file that is not whole yet, or does not parse, is text", () => {
  const value = {name: "made-up", count: 3, ok: true, none: null, list: [1, {deep: "<x>"}], empty: {}};
  const html = pane(rec({main_result: main("data.json")}), {part: part(JSON.stringify(value))});
  assert.match(html, /<div class="rvjson"><details class="rvj" open><summary>\{6 keys\}<\/summary>/);
  assert.match(html, /<span class="rvj-key">name<\/span>: <span class="rvj-string">&quot;made-up&quot;<\/span>/);
  assert.match(html, /<span class="rvj-key">count<\/span>: <span class="rvj-number">3<\/span>/);
  assert.match(html, /<span class="rvj-key">none<\/span>: <span class="rvj-null">null<\/span>/);
  assert.match(html, /<details class="rvj"><summary><span class="rvj-key">list<\/span>: \[2 items\]<\/summary>/, "below the top: folded");
  assert.match(html, /&quot;&lt;x&gt;&quot;/);
  assert.match(html, /<span class="rvj-key">empty<\/span>: \{\}/);
  assert.match(pane(rec({main_result: main("data.json")}), {part: part('{"a": [1, 2', {eof: false})}), /<pre class="rvtext">\{&quot;a&quot;: \[1, 2<\/pre>/);
  assert.match(pane(rec({main_result: main("data.json")}), {part: part("not json")}), /<pre class="rvtext">not json<\/pre>/);
  const big = RR.jsonTree(Array.from({length: 10000}, (_, i) => i), esc);
  assert.ok(big.length < 400000 && big.includes("…"), "a very large value stops being drawn");
});

test("a log shows its end first; the part before it is one click away", () => {
  const html = pane(rec({main_result: main("run.log", {size: 900000})}), {part: part("last made-up lines\n", {from: 880000, to: 900000, shown: 20000})});
  assert.match(html, /<button type="button" data-rvmore="before">Show the part before this<\/button><span class="rvnote">The end of the file: 20,000 bytes of 900,000 bytes/);
  assert.ok(html.indexOf("data-rvmore") < html.indexOf("last made-up lines"), "the button is above the text: earlier lines go above");
  assert.doesNotMatch(html, /data-rvmore="all"/);
  assert.doesNotMatch(pane(rec({main_result: main("run.log", {size: 19})}), {part: part("last made-up lines\n", {from: 0, to: 19, shown: 19})}), /data-rvmore/);
});

test("a failed run: Ran, but it failed, the reason, the errors, what it created; no result, no success words", () => {
  const html = pane(rec({exit: 1, status: "failed", main_result: null, results: [],
    files: {created: [{path: "half.txt"}], changed: [{path: "state.json"}], deleted: []},
    stderr: {tail: "Traceback (made-up)\nValueError: no such column", lines_total: 30, truncated: true},
    summary: {text: "The run failed: it ended with exit code 1.\nIts last error line: ValueError: no such column\nBefore it failed: 1 file created, 1 file changed.", by: "code"}}));
  assert.match(html, /^<section class="rvcard rvfail"><p class="rvkick">Ran, but it failed<\/p><h2>It ended with exit code 1\.<\/h2>/);
  assert.match(html, /<section class="rvsum2"><p class="rvstatus">Status: failed<\/p><p>The run failed: it ended with exit code 1\.<\/p><p>Its last error line: ValueError: no such column<\/p><p>Before it failed: 1 file created, 1 file changed\.<\/p><small>Summary written by code, from the run's record\.<\/small><\/section>/);
  assert.match(html, /<pre class="rvtext rverr">Traceback \(made-up\)\nValueError: no such column<\/pre>/);
  assert.match(html, /<h3 class="rvh">What it created before it failed<\/h3><ul class="rvfiles"><li>half\.txt<\/li><li>state\.json<\/li><\/ul>/);
  assert.match(html, /What the script printed<\/b><span>1 line, 30 lines of errors or warnings<\/span>/);
  assert.match(html, /The last lines of 30 lines\./);
  assert.match(html, /data-rvact="folder"/);
  assert.doesNotMatch(html, /Your result|ready|data-rvact="open"|download=|Status: passed/i);
  const stopped = pane(rec({exit: null, timed_out: true, status: "failed", main_result: null, summary: null, stderr: {tail: "", lines_total: 0}}));
  assert.match(stopped, /<h2>It was stopped at the time limit\.<\/h2>/);
  assert.match(stopped, /<section class="rvsum2"><p class="rvstatus">Status: failed<\/p><\/section>/, "no summary: the status line alone");
});

test("a run Audit has not judged never says passed (D467): not judged, with the reason", () => {
  const html = pane(rec({status: "not_judged", main_result: main("title.txt"), summary: {text: "Not judged: budget reached, $20 of $20, before Audit could read the result.", by: "code"}}));
  assert.match(html, /<p class="rvkick">Your result, not judged<\/p><h2>title\.txt<\/h2>/);
  assert.match(html, /<p class="rvstatus">Status: not judged<\/p><p>Not judged: budget reached, \$20 of \$20, before Audit could read the result\.<\/p>/);
  assert.doesNotMatch(html, /passed/i);
});

test("a partial run keeps its result and says partial; several files and none picked are listed", () => {
  const partial = pane(rec({status: "partial", main_result: main("title.txt"), summary: {text: "The run finished, but the result is partial: made-up.", by: "code"}}),
    {part: part("x")});
  assert.match(partial, /<p class="rvkick">Your result, but it is partial<\/p><h2>title\.txt<\/h2>/);
  assert.match(partial, /<p class="rvstatus">Status: partial<\/p><p>The run finished, but the result is partial: made-up\.<\/p><small>Summary written by code, from the run's record\.<\/small>/);
  const cheerful = pane(rec({status: "partial", main_result: main("title.txt"), summary: {text: "Everything looks fine.", by: "audit"}}), {part: part("x")});
  assert.match(cheerful, /<p class="rvstatus">Status: partial<\/p><p>Everything looks fine\.<\/p><small>Summary written by Audit/,
    "the status is code's, on its own line; Audit's words stay as written");
  const several = pane(rec({main_result: null, results: ["a.md", "b.json"], files: {created: [{path: "a.md"}, {path: "b.json"}], changed: [], deleted: []}}));
  assert.match(several, /<p class="rvkick">The run wrote these files<\/p><h2>2 files<\/h2>/);
  assert.match(several, /<ul class="rvfiles"><li>a\.md<\/li><li>b\.json<\/li><\/ul>/);
  assert.match(several, /data-key="rv-printed" open>/, "with no file to show, what it printed is open");
  assert.doesNotMatch(several, /data-rvact="open"|download=/);
  const none = pane(rec({main_result: null, results: [], files: {created: [], changed: [], deleted: []}}));
  assert.match(none, /<p class="rvkick">The run finished and left no result file<\/p><p class="rvnote">In ~\/made-up\/work · nothing in the folder changed/);
});

test("repeated runs: the latest with its time; earlier ones in a folded list, newest first, not stacked on the page", () => {
  const old = {id: "rr-W-1-0", run_output: "run_output/rr-W-1-0.json", t: "2026-01-01T09:00:00", exit: 1, result: ""};
  const html = RR.html({rec: rec(), row, list: [old, row], runQ: "", files: []}, esc, RV.table);
  assert.match(html, /<details class="rvmore" data-key="rv-older"><summary><b>Earlier runs<\/b><span>1 earlier run<\/span><\/summary>/);
  assert.match(html, /<li><button type="button" class="slink" data-rr="rr-W-1-1" aria-current="true">2 Jan 2026, 03:04<\/button><span class="rvnote">Latest run · notes\.md<\/span><\/li><li><button type="button" class="slink" data-rr="rr-W-1-0">1 Jan 2026, 09:00<\/button><span class="rvnote"> failed<\/span>/);
  assert.equal((html.match(/rvcard/g) || []).length, 1, "one result on the page");
  assert.match(RR.html({rec: rec(), row: old, list: [old, row], runQ: "", files: []}, esc, RV.table), /Your result \(an earlier run\)/);
});

test("a refusal from Open file is shown in the card; a record that cannot be read says so", () => {
  assert.match(pane(rec(), {msg: "This kind of file is not opened from here. Use Show in folder."}),
    /<\/div><p class="rvmsg">This kind of file is not opened from here\. Use Show in folder\.<\/p><\/section>/);
  assert.equal(pane(null, {loading: true}), '<p class="rvnote">Opening…</p>');
  assert.equal(pane(null), `<p class="rvnote">${RR.WORDS.noRecord}</p>`);
  assert.equal(pane({schema: "something-else/9"}), `<p class="rvnote">${RR.WORDS.noRecord}</p>`);
});

test("no output type or file name is written into the script", () => {
  const src = require("node:fs").readFileSync(path.join(STATIC, "js/run_result.js"), "utf8");
  for (const word of ["digest", "pulse", "title.txt", "report.md", "website", "prd", "sales"]) assert.ok(!src.toLowerCase().includes(word), word);
});

test("the search box hides the rows that do not match, in place, and says how many do", () => {
  const tr = t => ({textContent: t, hidden: false});
  const rows = [tr("made-up apple 3"), tr("Made-Up pear 5"), tr("other 7")], count = {textContent: "3 rows in the file", dataset: {}};
  const box = {value: ""}, doc = {activeElement: box,
    querySelector: sel => sel.includes("data-rvq") ? box : sel.includes("data-rvcount") ? count : null, querySelectorAll: () => rows};
  RR._state.q = "MADE-up";
  RR.filter(doc);
  assert.deepEqual(rows.map(r => r.hidden), [false, false, true]);
  assert.equal(count.textContent, "2 rows of those shown match");
  RR._state.q = "";
  RR.filter(doc);
  assert.deepEqual(rows.map(r => r.hidden), [false, false, false]);
  assert.equal(count.textContent, "3 rows in the file");
  RR.filter({querySelector: () => null, querySelectorAll: () => []});      // no table on the page: nothing to do
});

test("the summary shows the home folder as ~, as the card does; other text is left as written", () => {
  const r = rec({folder: "/made-up-home/ann/work/out", folder_shown: "~/work/out"});
  assert.equal(RR.tilde(r, "Location: /made-up-home/ann/work/out/title.txt, newly created."), "Location: ~/work/out/title.txt, newly created.");
  assert.equal(RR.tilde(r, "/made-up-home/ann and /made-up-home/ann/a, not /made-up-home/ann2/a"), "~ and ~/a, not /made-up-home/ann2/a");
  assert.equal(RR.tilde(r, "No path here."), "No path here.");
  assert.equal(RR.tilde(rec(), "In /made-up/work/x"), "In /made-up/work/x", "the record names no home folder");
  assert.equal(RR.tilde({folder: "/made-up-home/ann/work", folder_shown: "/made-up-home/ann/work"}, "/made-up-home/ann/work"), "/made-up-home/ann/work");
  assert.equal(RR.tilde(null, "x"), "x");
  const html = pane({...r, summary: {text: "Saved to /made-up-home/ann/work/out/title.txt.", by: "audit"}});
  assert.match(html, /<p>Saved to ~\/work\/out\/title\.txt\.<\/p>/);
  assert.doesNotMatch(html.split('class="rvsum2"')[1].split("</section>")[0], /made-up-home/);
});

test("with a teammate's side panel open the pane leaves it room, so the card and the summary wrap", () => {
  const css = require("node:fs").readFileSync(path.join(STATIC, "css/result_view.css"), "utf8");
  const pad = "padding-right:calc(min(360px,100% - 32px) + 28px)";
  assert.ok(css.includes(`@media (min-width:1181px){#sview .sapp.chatclosed .sstage:has(.sdrawer.open) #rvpane:not(.rvbar){${pad}}}`));
  assert.ok(css.includes(`@media (min-width:1521px){#sview .sstage:has(.sdrawer.open) #rvpane:not(.rvbar){${pad}}}`));
  const j2 = require("node:fs").readFileSync(path.join(STATIC, "css/j2.css"), "utf8");
  assert.ok(j2.includes("#sview .sdrawer{position:absolute;top:14px;right:16px;bottom:14px;width:min(360px,calc(100% - 32px));"), "the panel's own width and place, which the padding follows");
  assert.match(css, /#sview \.rvcard \.rvnote\{margin:0;overflow-wrap:anywhere\}/);
});
