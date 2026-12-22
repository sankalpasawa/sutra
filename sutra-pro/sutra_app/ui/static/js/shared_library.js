/* shared_library.js - the central library's line on the library page (D501).

   The library page's tools row has a place for it (the page's E43: #sharedlib, hidden). This script asks the app what the Shared layer knows
   (GET /api/shared-library: this computer's own record, never the network) and writes one line there:

       Shared library: synced 3 Dec 2026, 11:20. 4 taken, 1 to view, 1 not taken.   [Sync]

   "Sync" posts /api/shared-library/sync (the app pulls the shared repository, checks every item and takes what passes) and writes the line again;
   when something new was taken the page's own catalog is loaded again, so the new templates are on the shelf at once. Offline, without git or
   without access the app says so in plain words and the line shows them with the time of the last good sync. With no shared library set the
   place stays hidden: nothing of this shows.

   Sharing (the page's E44): a business's section template, a run template and a folder a run built each have a Share button, hidden until a shared
   library is set. A click asks the app what a share would send (POST /api/shared-library/share/check: the cleaning check runs on exactly that, and
   nothing leaves this computer) and shows it in a box under the button: the item's name and version, its files, what is left out, and every finding
   when it is refused. "Open a pull request" then posts /api/shared-library/share with the digest of what was shown; the app pushes a branch and opens
   the pull request with the owner's own GitHub login. Nothing is merged from here: the box says so and links to the pull request.

     SharedLibrary.refOf(button)            what a Share button names: {kind, ...} for the app, or null when its marks are not ones this script made
     SharedLibrary.boxHtml(o)               the box's HTML for {loading | seen | sending | done | failed}, pure
     SharedLibrary.lineHtml(status, busy)   the line's HTML for a status of /api/shared-library ("" when there is nothing to show), pure
     SharedLibrary.when(iso)                "3 Dec 2026, 11:20" for the app's local time stamp, "" for anything else
     SharedLibrary.init()                   once; false when it has run already or there is no document
     SharedLibrary.state()                  {started, status, busy}
   Every word from the wire is escaped. A classic script with ONE global, SharedLibrary; in node it is module.exports. */
(function (root) {
  "use strict";

  const S = {started: false, status: null, busy: false};
  const doc = () => root.document || null;
  const esc = v => String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const enc = encodeURIComponent;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WORDS = Object.freeze({name: "Shared library", sync: "Sync", syncing: "Syncing…", never: "not synced yet.", synced: "synced", last: "Last synced",
    noAnswer: "The app is not responding.", taken: "taken", view: "to view", refused: "not taken"});
  // The team, for a route of Sutra's own: SutraCtx adds `dept` to J2's paths only.
  const deptQ = () => { const c = root.SutraCtx; return c && typeof c.dept === "string" && c.dept !== "" ? "?dept=" + enc(c.dept) : ""; };

  function when(iso) {
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(typeof iso === "string" ? iso : "");
    if (!m || +m[2] < 1 || +m[2] > 12) return "";
    return (+m[3]) + " " + MONTHS[+m[2] - 1] + " " + m[1] + ", " + m[4] + ":" + m[5];
  }

  function lineHtml(status, busy) {
    const s = status && typeof status === "object" ? status : null;
    const error = s && typeof s.error === "string" ? s.error : "";
    if (!s || (s.connected !== true && error === "")) return "";          // no shared library is set: nothing shows
    const c = s.counts && typeof s.counts === "object" ? s.counts : {};
    const n = k => (Number.isInteger(c[k]) && c[k] > 0 ? c[k] : 0);
    const parts = [[n("taken"), WORDS.taken], [n("shared"), WORDS.view], [n("refused"), WORDS.refused]].filter(p => p[0] > 0).map(p => p[0] + " " + p[1]);
    const at = when(s.last_ok);
    let words;
    if (error !== "") words = esc(error) + (at ? " " + WORDS.last + " " + esc(at) + "." : "");
    else if (!at) words = WORDS.never;
    else words = WORDS.synced + " " + esc(at) + "." + (parts.length ? " " + esc(parts.join(", ")) + "." : "");
    const button = s.connected === true ? ' <button type="button" class="ghost" data-sharedsync="1"' + (busy ? " disabled" : "") + ">" + (busy ? WORDS.syncing : WORDS.sync) + "</button>" : "";
    return '<span data-sharedwords="1"' + (error !== "" ? ' role="status"' : "") + ">" + WORDS.name + ": " + words + "</span>" + button;
  }

  /* ---- sharing one item ---- */
  const SHARE = Object.freeze({checking: "Checking what would be shared\u2026", send: "Open a pull request", sending: "Sending\u2026", cancel: "Cancel", close: "Close",
    files: "Files", left: "Left on this computer", found: "The cleaning check found", noAnswer: "The app is not responding.",
    review: "Nothing is added to the shared library until the pull request is reviewed and merged.", opened: "The pull request is open:",
    pushed: "The branch was pushed."});
  const KINDS = Object.freeze({template: "section template", "run-template": "run template", program: "program"});
  const PLAIN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/;

  function refOf(button) {
    const d = button && button.dataset ? button.dataset : null;
    if (!d || !Object.prototype.hasOwnProperty.call(KINDS, d.share)) return null;
    if (d.share === "template") {
      const p = String(d.sharekey || "").split("/");
      if (p.length !== 4 || !p.slice(0, 3).every(x => PLAIN.test(x)) || !/^v[1-9][0-9]{0,5}$/.test(p[3])) return null;          // the shelf's key: <type>/<section>/<name>/v<N>
      return {kind: "template", artifact: p[0], section: p[1], slug: p[2], version: +p[3].slice(1)};
    }
    if (d.share === "run-template") return PLAIN.test(String(d.sharekey || "")) ? {kind: "run-template", id: d.sharekey} : null;
    return /^j2-[A-Za-z0-9_-]{1,120}$/.test(String(d.sharerun || "")) && PLAIN.test(String(d.sharetype || "")) ? {kind: "program", run: d.sharerun, type: d.sharetype} : null;
  }

  const safeUrl = u => (typeof u === "string" && /^https:\/\/github\.com\/[A-Za-z0-9_.\/-]+$/.test(u) ? u : "");
  const list = (title, rows) => (rows.length ? "<h5>" + esc(title) + "</h5><ul>" + rows.map(r => "<li>" + r + "</li>").join("") + "</ul>" : "");

  function boxHtml(o) {
    o = o || {};
    const open = '<div class="startfrom sharebox" data-sharebox="1" role="group" aria-label="Share">', close = "</div>";
    const cancel = words => '<button type="button" class="ghost" data-sharedo="cancel">' + words + "</button>";
    const note = (words, alert) => (alert ? '<p data-sf="note" role="alert">' : '<p class="empty" role="status">') + words + "</p>";          // the page's own red line for a refusal only
    if (o.loading) return open + note(SHARE.checking) + close;
    if (o.failed) return open + note(esc(o.failed), true) + '<span class="sfacts">' + cancel(SHARE.close) + "</span>" + close;
    const s = o.seen && typeof o.seen === "object" ? o.seen : {};
    if (o.done) {
      const d = o.done, url = safeUrl(d.pr);
      return open + '<div class="sharewhat"><p>' + (url ? SHARE.opened + ' <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + "</a>" : esc(d.note || SHARE.pushed)) +
        "</p><p>" + SHARE.review + "</p></div>" + '<span class="sfacts">' + cancel(SHARE.close) + "</span>" + close;
    }
    const files = (Array.isArray(s.files) ? s.files : []).filter(f => f && typeof f.path === "string");
    const left = (Array.isArray(s.left_out) ? s.left_out : []).filter(x => typeof x === "string");
    const found = (Array.isArray(s.findings) ? s.findings : []).filter(f => f && typeof f.words === "string");
    const head = typeof s.name === "string" && s.name !== "" ? "<p><b>" + esc(s.name) + "</b>" + (Number.isInteger(s.version) ? " v" + s.version : "") +
      (KINDS[s.kind] ? ' <span class="empty">' + KINDS[s.kind] + "</span>" : "") + "</p>" : "";
    const body = '<div class="sharewhat">' + head +
      list(SHARE.files, files.map(f => '<span class="mono">' + esc(f.path) + "</span>" + (Number.isFinite(f.bytes) ? ' <span class="empty">' + esc(f.bytes) + " bytes</span>" : ""))) +
      list(SHARE.left, left.map(x => '<span class="mono">' + esc(x) + "</span>")) +
      list(SHARE.found, found.map(f => (f.file ? '<span class="mono">' + esc(f.file) + "</span>" : "the item") + (Number.isInteger(f.line) ? ", line " + f.line : "") + ": " + esc(f.words))) + "</div>";
    if (s.ok !== true) {
      const why = found.length ? "" : note(esc(typeof s.refusal === "string" && s.refusal !== "" ? s.refusal : SHARE.noAnswer), true);
      return open + body + why + '<span class="sfacts">' + cancel(SHARE.close) + "</span>" + close;
    }
    return open + body + "<p>" + SHARE.review + "</p>" + '<span class="sfacts"><button type="button" class="send" data-sharedo="send"' + (o.sending ? " disabled" : "") + ">" +
      (o.sending ? SHARE.sending : SHARE.send) + "</button> " + cancel(SHARE.cancel) + "</span>" + close;
  }

  const X = {open: null};          // the open box: {button, box, ref, o}
  const post = (path, body) => root.fetch(path + deptQ(), {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)})
    .then(r => r.json().catch(() => null), () => null);

  function drawBox() {
    const x = X.open;
    if (x && x.box.isConnected) x.box.innerHTML = boxHtml(x.o).replace(/^<div[^>]*>/, "").replace(/<\/div>$/, "");
  }

  function closeBox() {
    const x = X.open;
    X.open = null;
    if (!x) return;
    if (x.box.parentNode) x.box.parentNode.removeChild(x.box);
    if (x.button.isConnected) x.button.focus();
  }

  function openBox(button) {
    const ref = refOf(button), d = doc();
    if (!ref || !d || typeof root.fetch !== "function") return false;
    closeBox();
    const holder = d.createElement("div");
    holder.innerHTML = boxHtml({loading: true});
    const box = holder.firstChild, x = {button: button, box: box, ref: ref, o: {loading: true}};
    button.insertAdjacentElement("afterend", box);
    X.open = x;
    post("/api/shared-library/share/check", ref).then(seen => {
      if (X.open !== x) return;
      x.o = seen && typeof seen === "object" ? {seen: seen} : {failed: SHARE.noAnswer};
      drawBox();
      const first = box.querySelector("button");
      if (first) first.focus();
    });
    return true;
  }

  function sendBox() {
    const x = X.open;
    if (!x || !x.o.seen || x.o.seen.ok !== true || x.o.sending) return false;
    x.o = {seen: x.o.seen, sending: true};
    drawBox();
    post("/api/shared-library/share", Object.assign({}, x.ref, {digest: x.o.seen.digest})).then(got => {
      if (X.open !== x) return;
      if (!got || typeof got !== "object") x.o = {failed: SHARE.noAnswer};
      else if (got.ok === true) x.o = {seen: x.o.seen, done: got};
      else x.o = {seen: got.name ? got : Object.assign({}, x.o.seen, {ok: false, findings: got.findings || [], refusal: got.refusal})};
      drawBox();
    });
    return true;
  }

  // the Share buttons are in the page, hidden (E44): shown while a shared library is set
  function showButtons() {
    const d = doc();
    if (!d || typeof d.querySelectorAll !== "function") return;
    const on = !!(S.status && S.status.connected === true);
    d.querySelectorAll("#pane-catalog [data-share]").forEach(b => { if (b.hidden === on) b.hidden = !on; });
  }

  function draw() {
    showButtons();
    const d = doc(), place = d && d.getElementById("sharedlib");
    if (!place) return false;
    const html = lineHtml(S.status, S.busy);
    if (place.dataset.sharedhtml === html) return true;          // the observer below fires on our own write too: write only a change
    place.dataset.sharedhtml = html;
    place.innerHTML = html;
    place.hidden = html === "";
    return true;
  }

  const takenOf = s => (s && s.counts && Number.isInteger(s.counts.taken) ? s.counts.taken : 0);

  function ask() {
    if (typeof root.fetch !== "function") return Promise.resolve(false);
    return root.fetch("/api/shared-library" + deptQ(), {cache: "no-store"})
      .then(r => (r.ok ? r.json() : null), () => null)
      .then(got => { if (got && typeof got === "object") S.status = got; draw(); return !!got; });
  }

  function sync() {
    if (S.busy || typeof root.fetch !== "function") return Promise.resolve(false);
    const before = takenOf(S.status), commit = S.status && S.status.commit;
    S.busy = true;
    draw();
    return root.fetch("/api/shared-library/sync" + deptQ(), {method: "POST"})
      .then(r => (r.ok ? r.json() : null), () => null)
      .then(got => {
        S.busy = false;
        if (got && typeof got === "object") S.status = got;
        else S.status = Object.assign({}, S.status || {}, {error: WORDS.noAnswer});
        draw();
        // something new was taken: the page's own catalog is read again, so it is on the shelf now
        if (got && (takenOf(got) !== before || got.commit !== commit) && typeof root.loadCatalog === "function") root.loadCatalog();
        return !!got;
      });
  }

  function onClick(e) {
    const el = e && e.target && typeof e.target.closest === "function" ? e.target : null;
    if (!el) return false;
    if (el.closest("#sharedlib [data-sharedsync]")) { e.preventDefault(); sync(); return true; }
    const share = el.closest("#pane-catalog [data-share]");
    if (share) { e.preventDefault(); return openBox(share); }
    const act = el.closest("#pane-catalog [data-sharebox] [data-sharedo]");
    if (act) { e.preventDefault(); if (act.dataset.sharedo === "send") return sendBox(); closeBox(); return true; }
    return false;
  }

  function init() {
    const d = doc();
    if (S.started || !d || typeof d.addEventListener !== "function") return false;
    S.started = true;
    d.addEventListener("click", onClick);
    const pane = d.getElementById("pane-catalog");
    // the page draws its tools row again when the catalog is loaded again, and its panes on every click: the line is put back and the Share buttons shown
    if (pane && typeof root.MutationObserver === "function") new root.MutationObserver(() => { draw(); }).observe(pane, {childList: true, subtree: true});
    ask();
    return true;
  }

  const api = Object.freeze({WORDS: WORDS, SHARE: SHARE, when: when, lineHtml: lineHtml, refOf: refOf, boxHtml: boxHtml, init: init, sync: sync, ask: ask, state: () => ({started: S.started, status: S.status, busy: S.busy})});
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.SharedLibrary = api; init(); }
})(typeof self !== "undefined" ? self : this);
