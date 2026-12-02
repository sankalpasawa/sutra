/* library_ext.js - Sutra's own behaviour on the library page (/d/<team>/library), added without editing J2's page script (D474).

   The page is J2's, ported; what Sutra adds to it lives here and is loaded by dept_ext.js on the library page only, after start_from.js.

     "Start from this"   a click on [data-act="start-from"] in the catalog (the button the page's E38 draws in the header of a finished artifact) opens
                         StartFrom's box under the button. The run's own team is looked up from the run (the library lists every team's work).

     LibraryExt.init()   once; returns false when it has run already or there is no document
     LibraryExt.state()  {started}

   A classic script with ONE global, LibraryExt; in node it is module.exports. */
(function (root) {
  "use strict";

  const S = {started: false};
  const doc = () => root.document || null;
  // the page's own buttons: no new look on the library page
  const BOX = Object.freeze({box: "startfrom", input: "", start: "pri", cancel: "ghost"});

  function onClick(e) {
    const b = e && e.target && typeof e.target.closest === "function" ? e.target.closest('#pane-catalog [data-act="start-from"]') : null;
    if (!b || !root.StartFrom || !root.SutraCtx) return false;
    if (typeof e.preventDefault === "function") e.preventDefault();
    root.StartFrom.open(b, {api: root.SutraCtx.api, classes: BOX});
    return true;
  }

  function init() {
    const d = doc();
    if (S.started || !d || typeof d.addEventListener !== "function") return false;
    S.started = true;
    d.addEventListener("click", onClick);
    return true;
  }

  const api = Object.freeze({init: init, onClick: onClick, state: () => ({started: S.started}), BOX: BOX});
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.LibraryExt = api; init(); }
})(typeof self !== "undefined" ? self : this);
