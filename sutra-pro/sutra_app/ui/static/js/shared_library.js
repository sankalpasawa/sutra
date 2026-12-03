/* shared_library.js - the central library's line on the library page (D484).

   The library page's tools row has a place for it (the page's E43: #sharedlib, hidden). This script asks the app what the Shared layer knows
   (GET /api/shared-library: this computer's own record, never the network) and writes one line there:

       Shared library: synced 3 Dec 2026, 11:20. 4 taken, 1 to view, 1 not taken.   [Sync]

   "Sync" posts /api/shared-library/sync (the app pulls the shared repository, checks every item and takes what passes) and writes the line again;
   when something new was taken the page's own catalog is loaded again, so the new templates are on the shelf at once. Offline, without git or
   without access the app says so in plain words and the line shows them with the time of the last good sync. With no shared library set the
   place stays hidden: nothing of this shows.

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

  function draw() {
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
    const t = e && e.target && typeof e.target.closest === "function" ? e.target.closest("#sharedlib [data-sharedsync]") : null;
    if (!t) return false;
    e.preventDefault();
    sync();
    return true;
  }

  function init() {
    const d = doc();
    if (S.started || !d || typeof d.addEventListener !== "function") return false;
    S.started = true;
    d.addEventListener("click", onClick);
    const pane = d.getElementById("pane-catalog");
    // the page draws its tools row again when the catalog is loaded again: the line is put back
    if (pane && typeof root.MutationObserver === "function") new root.MutationObserver(() => { draw(); }).observe(pane, {childList: true});
    ask();
    return true;
  }

  const api = Object.freeze({WORDS: WORDS, when: when, lineHtml: lineHtml, init: init, sync: sync, ask: ask, state: () => ({started: S.started, status: S.status, busy: S.busy})});
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.SharedLibrary = api; init(); }
})(typeof self !== "undefined" ? self : this);
