/* start_from.js - "Start from this": continue a finished run with the owner's words (D475, library bug 17).

   A run that ended done, or done with open items, can be continued: the team keeps its plan and its files, and what the owner writes becomes a change request.
   Nothing offered that before. "Try again" starts the same brief fresh (only for a run that stopped or crashed) and "+ New run" starts blank. The button is on
   the done card of a finished run (chat_view.js, wired by home.js) and in the header of an artifact on the library's Artifacts shelf (the page's E38, wired by
   dept_ext.js). It asks "What should change?" in a small box under the button and sends

       POST /api/tasks {dept_id, text, follows: <the finished run's task>}

   the route that already existed. The server refuses a run that did not finish (409 `not_continuable`, in plain words) and never starts a second run beside a live one: the new
   task then waits its turn (status `queued`), and the box says so instead of leaving the page.

     canStart(status)                 true for "done" and "done_with_open_items", false for everything else (stopped, crashed, cancelled, a live run, not recorded)
     button(o)                        the button's markup, or "" when the run cannot be continued or has no id to name it by: {status, taskId, runId, deptId, cls}
     boxHtml(cls)                     the box: a label, the words, Start and Cancel, a line for what went wrong
     send(api, o, words)              -> {ok: true, task} or {ok: false, message}. o = {deptId, taskId} or {deptId, runId}: a run id is looked up first
                                      (GET /api/runs/<run>), since the library knows a run and the route wants its task
     open(button, o)                  the DOM half: draws the box after `button` (once), wires Start and Cancel, calls o.onStarted(task) or goes to the team's page
     teamHref(deptId)                 "/d/<team>/"
   Every word from the wire is escaped; an id that does not look like one draws no button and sends nothing.

   A classic script with ONE global, StartFrom; in node it is module.exports. */
(function (root) {
  "use strict";

  const text = v => (typeof v === "string" ? v : (Number.isFinite(v) ? String(v) : ""));
  const ENTITIES = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
  const esc = v => text(v).replace(/[&<>"']/g, c => ENTITIES[c]);
  const TASK_ID = /^tsk_[0-9a-f]{12}$/;
  const RUN_ID = /^j2-[A-Za-z0-9_-]{1,120}$/;
  const DEPT_ID = /^[A-Za-z0-9_.:-]{1,120}$/;
  const FINISHED = Object.freeze(["done", "done_with_open_items"]);
  const CLASSES = Object.freeze({button: "lbtn", box: "startfrom", input: "", start: "send", cancel: "lbtn"});
  const WORDS = Object.freeze({
    label: "Start from this",
    ask: "What should change?",
    hint: "Say what to change. The team keeps the plan and the files of this run.",
    start: "Start",
    cancel: "Cancel",
    empty: "Say what should change first.",
    noRun: "This run cannot be continued: the app has no record of it.",
    notContinuable: "This run didn't finish, so it can't be continued. Start a new run instead.",
    failed: "That did not work. Try again in a moment.",
    queued: "Added. It starts when the team's current run has ended."});

  const canStart = status => FINISHED.includes(text(status));
  const okDept = id => DEPT_ID.test(text(id)) && text(id) !== "." && text(id) !== "..";
  const teamHref = deptId => (okDept(deptId) ? "/d/" + encodeURIComponent(text(deptId)) + "/" : "");

  function button(o) {
    o = o || {};
    const task = TASK_ID.test(text(o.taskId)) ? text(o.taskId) : "";
    const run = RUN_ID.test(text(o.runId)) ? text(o.runId) : "";
    if (!canStart(o.status) || (!task && !run)) return "";
    return '<button type="button" class="' + esc(text(o.cls) || CLASSES.button) + '" data-act="start-from"' + (task ? ' data-task="' + esc(task) + '"' : "") +
      (run ? ' data-sfrun="' + esc(run) + '"' : "") + (okDept(o.deptId) ? ' data-dept="' + esc(text(o.deptId)) + '"' : "") + ">" + WORDS.label + "</button>";
  }

  function boxHtml(cls) {
    const c = Object.assign({}, CLASSES, cls || {});
    return '<div class="' + esc(c.box) + '" data-startfrom-box="1"><label><span>' + WORDS.ask + '</span><textarea' + (c.input ? ' class="' + esc(c.input) + '"' : "") +
      ' rows="2" maxlength="20000" aria-label="' + WORDS.ask + '" placeholder="' + esc(WORDS.hint) + '"></textarea></label>' +
      '<span class="sfacts"><button type="button" class="' + esc(c.start) + '" data-sf="start">' + WORDS.start + '</button> <button type="button" class="' + esc(c.cancel) +
      '" data-sf="cancel">' + WORDS.cancel + '</button></span><p data-sf="note" role="alert" hidden></p></div>';
  }

  // `not_continuable` (409, D480): the followed run was stopped, crashed or was cancelled. It has its own sentence here, whatever the server's wording
  const messageOf = e => (e && e.code === "not_continuable" ? WORDS.notContinuable : e && typeof e.message === "string" && e.message !== "" ? e.message : WORDS.failed);

  async function send(api, o, words) {
    o = o || {};
    const said = text(words).trim();
    if (said === "") return {ok: false, message: WORDS.empty};
    let task = TASK_ID.test(text(o.taskId)) ? text(o.taskId) : "";
    let dept = okDept(o.deptId) ? text(o.deptId) : "";
    if (!task) {
      if (!RUN_ID.test(text(o.runId))) return {ok: false, message: WORDS.noRun};
      try {
        const ref = await api.get("/api/runs/" + encodeURIComponent(text(o.runId)));
        task = ref && TASK_ID.test(text(ref.task_id)) ? text(ref.task_id) : "";
        if (ref && okDept(ref.dept_id)) dept = text(ref.dept_id);          // the run's own team: the library lists every team's work
      } catch (e) {
        return {ok: false, message: e && e.status === 404 ? WORDS.noRun : messageOf(e)};
      }
      if (!task) return {ok: false, message: WORDS.noRun};
    }
    if (!dept) return {ok: false, message: WORDS.noRun};
    try {
      return {ok: true, task: await api.post("/api/tasks", {dept_id: dept, text: said, follows: task})};
    } catch (e) {
      return {ok: false, message: messageOf(e)};          // a run that did not finish (409 not_continuable), or the server's own sentence: a run still going (409 busy), a team that is gone (404)
    }
  }

  // The DOM half. One box per button; a second click on the button puts the cursor back in it.
  function open(buttonEl, o) {
    o = o || {};
    if (!buttonEl || !buttonEl.parentNode) return null;
    const doc = buttonEl.ownerDocument;
    let box = buttonEl.nextElementSibling;
    if (!(box && box.getAttribute && box.getAttribute("data-startfrom-box") === "1")) {
      const holder = doc.createElement("div");
      holder.innerHTML = boxHtml(o.classes);
      box = holder.firstChild;
      buttonEl.parentNode.insertBefore(box, buttonEl.nextSibling);
    }
    const area = box.querySelector("textarea");
    const note = box.querySelector('[data-sf="note"]');
    const start = box.querySelector('[data-sf="start"]');
    const say = words => { note.textContent = words; note.hidden = words === ""; };
    const close = () => { if (box.parentNode) box.parentNode.removeChild(box); buttonEl.focus(); };
    if (box.dataset.wired !== "1") {
      box.dataset.wired = "1";
      box.addEventListener("click", async e => {
        const b = e.target.closest ? e.target.closest("[data-sf]") : null;
        if (!b || b.tagName !== "BUTTON") return;
        if (b.dataset.sf === "cancel") return close();
        start.disabled = true;
        say("");
        const got = await send(o.api, {deptId: o.deptId || buttonEl.dataset.dept, taskId: o.taskId || buttonEl.dataset.task, runId: o.runId || buttonEl.dataset.sfrun}, area.value);
        if (!got.ok) { start.disabled = false; say(got.message); area.focus(); return; }
        if (typeof o.onStarted === "function") { o.onStarted(got.task, {box: box, say: say, close: close}); return; }
        if (got.task && got.task.status === "queued") { say(WORDS.queued); area.disabled = true; return; }          // a live run is in the way: stay, and say so
        const href = teamHref(got.task && got.task.dept_id);
        if (href && doc.defaultView && doc.defaultView.location) doc.defaultView.location.assign(href);
      });
      box.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
    }
    area.focus();
    return box;
  }

  const api = Object.freeze({FINISHED: FINISHED, WORDS: WORDS, CLASSES: CLASSES, canStart: canStart, button: button, boxHtml: boxHtml, send: send, open: open, teamHref: teamHref});
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StartFrom = api;
})(typeof self !== "undefined" ? self : this);
