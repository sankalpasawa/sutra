"use strict";
// "Start from this" (D475, library bug 17): which runs it is offered for, what it sends, and what it says when the server refuses.
// Run with: node --test tests/ui/js/start_from.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "../../../sutra_app/ui");
const StartFrom = require(path.join(ROOT, "static/js/start_from.js"));
const ChatView = require(path.join(ROOT, "static/js/chat_view.js"));
const PAGE = fs.readFileSync(path.join(ROOT, "pages/j2_ui.html"), "utf8");

const TASK = "tsk_b7c8d9e0f1a2";
const RUN = "j2-19990101-000000-abcd";
class ApiError extends Error { constructor(status, message, code){ super(message); this.status = status; if (code) this.code = code; } }
// a made-up API: records every call and answers from a table
const fakeApi = answers => { const calls = []; const ask = (method, p, body) => { calls.push({method, path: p, body}); const a = answers[method + " " + p];
  if (a instanceof Error) return Promise.reject(a); if (a === undefined) return Promise.reject(new ApiError(404, "Not found.")); return Promise.resolve(a); };
  return {calls, get: p => ask("GET", p), post: (p, body) => ask("POST", p, body)}; };

// ---- which runs ---------------------------------------------------------------------------------------------------
test("only a run that ended done, or done with open items, can be continued", () => {
  assert.deepEqual([...StartFrom.FINISHED], ["done", "done_with_open_items"]);
  for (const s of StartFrom.FINISHED) assert.equal(StartFrom.canStart(s), true, s);
  for (const s of ["stopped", "crashed", "cancelled", "running", "starting", "waiting_user", "queued", "blocked", "not recorded", "", null, undefined, 7]) assert.equal(StartFrom.canStart(s), false, String(s));
});
test("the button names the run by its task or its run id, and is not drawn without one", () => {
  assert.equal(StartFrom.button({status: "done", taskId: TASK, deptId: "web"}), `<button type="button" class="lbtn" data-act="start-from" data-task="${TASK}" data-dept="web">Start from this</button>`);
  assert.equal(StartFrom.button({status: "done_with_open_items", runId: RUN, cls: "ghost"}), `<button type="button" class="ghost" data-act="start-from" data-sfrun="${RUN}">Start from this</button>`);
  for (const status of ["stopped", "crashed", "cancelled", "running", "not recorded"]) assert.equal(StartFrom.button({status, taskId: TASK, deptId: "web"}), "", status);
  assert.equal(StartFrom.button({status: "done"}), "");
  assert.equal(StartFrom.button({status: "done", taskId: "tsk_nope", runId: "<img>"}), "");
  assert.equal(StartFrom.button({status: "done", taskId: TASK, deptId: '"><b>'}), `<button type="button" class="lbtn" data-act="start-from" data-task="${TASK}">Start from this</button>`);
});

// ---- what it sends ------------------------------------------------------------------------------------------------
test("it posts the owner's words with follows set to the finished run's task", async () => {
  const api = fakeApi({"POST /api/tasks": {id: "tsk_000000000002", dept_id: "web", status: "starting", parent_task_id: TASK}});
  const got = await StartFrom.send(api, {deptId: "web", taskId: TASK}, "  Make the heading shorter  ");
  assert.deepEqual(api.calls, [{method: "POST", path: "/api/tasks", body: {dept_id: "web", text: "Make the heading shorter", follows: TASK}}]);
  assert.equal(got.ok, true);
  assert.equal(got.task.parent_task_id, TASK);
});
test("from the library it looks the run up first, and sends to the run's own team", async () => {
  const api = fakeApi({["GET /api/runs/" + RUN]: {run_id: RUN, task_id: TASK, dept_id: "sales", status: "done"}, "POST /api/tasks": {id: "tsk_000000000003", dept_id: "sales", status: "starting"}});
  const got = await StartFrom.send(api, {deptId: "web", runId: RUN}, "Add a pricing section");
  assert.deepEqual(api.calls.map(c => c.method + " " + c.path), ["GET /api/runs/" + RUN, "POST /api/tasks"]);
  assert.deepEqual(api.calls[1].body, {dept_id: "sales", text: "Add a pricing section", follows: TASK});          // the library page of Web shows Sales' work too
  assert.equal(got.ok, true);
});
test("empty words send nothing", async () => {
  const api = fakeApi({});
  for (const words of ["", "   ", "\n\t", null, undefined]) assert.deepEqual(await StartFrom.send(api, {deptId: "web", taskId: TASK}, words), {ok: false, message: "Say what should change first."});
  assert.deepEqual(api.calls, []);
});

// ---- what it says when it cannot -----------------------------------------------------------------------------------
test("a run that did not finish (409 not_continuable) has one plain sentence, whatever the server wrote", async () => {
  const said = "This run didn't finish, so it can't be continued. Start a new run instead.";
  assert.equal(StartFrom.WORDS.notContinuable, said);
  for (const wire of [said, "", "some other wording"]) {
    const api = fakeApi({"POST /api/tasks": new ApiError(409, wire, "not_continuable")});
    assert.deepEqual(await StartFrom.send(api, {deptId: "web", taskId: TASK}, "x"), {ok: false, message: said});
  }
});
test("the server's own sentence is shown for a run that is still going (409 busy)", async () => {
  const refusal = "That run has not finished yet, so there is nothing to continue from. Only a run that ended done, or done with open items, can be continued.";
  const api = fakeApi({"POST /api/tasks": new ApiError(409, refusal, "busy")});
  assert.deepEqual(await StartFrom.send(api, {deptId: "web", taskId: TASK}, "x"), {ok: false, message: refusal});
});
test("a run the app has no record of (a seed run: 404) cannot be continued, and nothing is posted", async () => {
  const api = fakeApi({});
  assert.deepEqual(await StartFrom.send(api, {deptId: "web", runId: RUN}, "x"), {ok: false, message: "This run cannot be continued: the app has no record of it."});
  assert.deepEqual(api.calls.map(c => c.method), ["GET"]);
  assert.deepEqual(await StartFrom.send(api, {deptId: "web", runId: "not a run id"}, "x"), {ok: false, message: "This run cannot be continued: the app has no record of it."});
  assert.equal(api.calls.length, 1, "an id that is not a run id asks nothing");
});
test("another failure of the lookup, or an error with no words, is said plainly", async () => {
  const down = fakeApi({["GET /api/runs/" + RUN]: new ApiError(503, "Try again in a moment.")});
  assert.deepEqual(await StartFrom.send(down, {runId: RUN}, "x"), {ok: false, message: "Try again in a moment."});
  const mute = fakeApi({"POST /api/tasks": Object.assign(new Error(""), {status: 500})});
  assert.deepEqual(await StartFrom.send(mute, {deptId: "web", taskId: TASK}, "x"), {ok: false, message: "That did not work. Try again in a moment."});
});
test("the box asks what should change, with Start and Cancel and a place for what went wrong", () => {
  const box = StartFrom.boxHtml({box: "row cans startfrom", input: "canswerbox", start: "send", cancel: "lbtn"});
  assert.match(box, /^<div class="row cans startfrom" data-startfrom-box="1"><label><span>What should change\?<\/span><textarea class="canswerbox"/);
  assert.match(box, /<button type="button" class="send" data-sf="start">Start<\/button> <button type="button" class="lbtn" data-sf="cancel">Cancel<\/button>/);
  assert.match(box, /<p data-sf="note" role="alert" hidden><\/p><\/div>$/);
  assert.match(StartFrom.boxHtml(), /<textarea rows="2"/);          // no class of its own on the library page: the page's text box
  assert.equal(StartFrom.teamHref("web"), "/d/web/");
  assert.equal(StartFrom.teamHref(".."), "");
});

// ---- the done card -------------------------------------------------------------------------------------------------
const ORG = {id: "cs_org", node_id: "root", kind: "org", title: "Sutra", writable: true, status: "active"};
const done = (status, over = {}) => ({id: 41, session_id: "cs_org", role: "agent", who: "sutra", kind: "card", text: "", state: "ok", at: "2026-11-04T10:00:00Z",
  card: Object.assign({type: "done", task_id: TASK, dept_id: "web", dept_name: "Web", title: "Landing page", status, outcome: "x"}, over)});
test("the done card of a finished run offers Start from this, beside Open the team", () => {
  for (const status of ["done", "done_with_open_items"]){
    const html = ChatView.transcript(ORG, [done(status)], {});
    assert.match(html, new RegExp(`<button type="button" class="lbtn" data-act="start-from" data-task="${TASK}" data-dept="web">Start from this</button>`), status);
    assert.match(html, /data-act="start-from"[^>]*>Start from this<\/button><a class="lbtn" data-act="open-team"/, status);
    assert.doesNotMatch(html, /retry-task/, status);
  }
});
test("a run that stopped or crashed has no Start from this: it has Try again", () => {
  for (const status of ["stopped", "crashed"]){
    assert.doesNotMatch(ChatView.transcript(ORG, [done(status)], {}), /start-from/, status);
    const offered = ChatView.transcript(ORG, [done(status)], {retryTasks: {[TASK]: true}});
    assert.match(offered, /data-act="retry-task"/, status);
    assert.doesNotMatch(offered, /start-from/, status);
  }
});
test("a card with an id the page does not know, or a step of a project, draws no button", () => {
  assert.doesNotMatch(ChatView.card(done("done", {task_id: "tsk_nope"}).card), /start-from/);
  assert.doesNotMatch(ChatView.card(done("done", {dept_id: ".."}).card), /start-from/);
  assert.doesNotMatch(ChatView.card(done("done", {project_id: "prj_0a1b2c3d4e5f"}).card), /start-from/);          // a project's step is continued by its project (D394)
});

// ---- the Artifacts shelf (the page's E38) ----------------------------------------------------------------------------
const line = from => { const i = PAGE.indexOf(from); assert.ok(i >= 0, `${from} is in the page`); return PAGE.slice(i, PAGE.indexOf("\n", i)); };
const shelf = vm.createContext({esc: s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]))});
vm.runInContext(line("const startFromBtn = ") + "\nthis.startFromBtn = startFromBtn;", shelf);
test("an artifact of a finished run has the button in its header, and no other artifact has", () => {
  for (const status of ["done", "done_with_open_items"]) assert.equal(shelf.startFromBtn({status, run: RUN}),
    `<div class="sfrow"><button type="button" class="ghost" data-act="start-from" data-sfrun="${RUN}">Start from this</button></div>`, status);
  for (const status of ["stopped", "crashed", "not recorded", "", undefined]) assert.equal(shelf.startFromBtn({status, run: RUN}), "", String(status));
  assert.equal(shelf.startFromBtn({status: "done", run: "<b>"}), "");
  assert.equal(shelf.startFromBtn({status: "done"}), "");
  assert.equal(shelf.startFromBtn(null), "");
  assert.ok(PAGE.includes('</div>${startFromBtn(cur)}${shelfView("artifact", cur.id)}'), "between the header's line and the item's views");
});
