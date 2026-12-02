/* library_ext.js - Sutra's own behaviour on the library page (/d/<team>/library), added without editing J2's page script (D474).

   The page is J2's, ported; what Sutra adds to it lives here and is loaded by dept_ext.js on the library page only, after start_from.js.

     "Start from this"   a click on [data-act="start-from"] in the catalog (the button the page's E38 draws in the header of a finished artifact) opens
                         StartFrom's box under the button. The run's own team is looked up from the run (the library lists every team's work).

     The tabs            the page's two tab lists (the three shelves; Summary / Agent-readable / Human-readable of an item) carry role="tab" but had no arrow
                         keys and no panel (bug 5 of the template library audit). Here: Left and Right move to the tab beside (round the ends), Home and End to
                         the first and the last, and the tab that gets the focus is opened, as a tab list does; the open tab is the one Tab reaches
                         (tabindex 0, the others -1); each tab names what it shows (aria-controls) and that box is a tabpanel named by its tab. The page
                         draws its tabs again when one is opened, so all of it is put back after every repaint (a MutationObserver on the catalog).

     LibraryExt.init()   once; returns false when it has run already or there is no document
     LibraryExt.state()  {started}
     LibraryExt.step(key, index, count)   the index a key moves to in a list of `count` tabs, or -1 for a key that is not one of the four

   A classic script with ONE global, LibraryExt; in node it is module.exports. */
(function (root) {
  "use strict";

  const S = {started: false};
  const doc = () => root.document || null;
  // the page's own buttons: no new look on the library page
  const BOX = Object.freeze({box: "startfrom", input: "", start: "ghost", cancel: "ghost"});

  function onClick(e) {
    const b = e && e.target && typeof e.target.closest === "function" ? e.target.closest('#pane-catalog [data-act="start-from"]') : null;
    if (!b || !root.StartFrom || !root.SutraCtx) return false;
    if (typeof e.preventDefault === "function") e.preventDefault();
    root.StartFrom.open(b, {api: root.SutraCtx.api, classes: BOX});
    return true;
  }

  /* ---- the tabs ---- */
  const step = (key, index, count) => (count < 1 ? -1 : key === "ArrowRight" ? (index + 1) % count : key === "ArrowLeft" ? (index - 1 + count) % count
    : key === "Home" ? 0 : key === "End" ? count - 1 : -1);
  const tabsOf = list => Array.from(list.querySelectorAll('[role="tab"]'));
  const set = (el, name, value) => { if (el.getAttribute(name) !== value) el.setAttribute(name, value); };          // never a write that changes nothing: the observer would run again
  const nameOf = tab => (tab.dataset.catview ? '[data-catview="' + tab.dataset.catview + '"]' : tab.dataset.shelftab ? '[data-shelftab="' + tab.dataset.shelftab + '"]' : "");

  function decorate() {
    const d = doc();
    const pane = d && d.getElementById("pane-catalog");
    if (!pane) return 0;
    let n = 0;
    pane.querySelectorAll('[role="tablist"]').forEach(list => {
      const tabs = tabsOf(list);
      const shelf = list.classList.contains("libviews");
      const panel = shelf ? d.getElementById("catbody") : list.nextElementSibling;          // the three shelves show in #catbody; an item's tabs show in the box under them
      const open = tabs.find(t => t.getAttribute("aria-selected") === "true") || tabs[0];
      if (panel) {
        if (!panel.id) panel.id = "shelfpanel";
        set(panel, "role", "tabpanel");
        if (open) set(panel, "aria-label", open.textContent.trim());
      }
      tabs.forEach(t => { set(t, "tabindex", t === open ? "0" : "-1"); if (panel) set(t, "aria-controls", panel.id); n += 1; });
    });
    return n;
  }

  function onKey(e) {
    const tab = e && e.target && typeof e.target.closest === "function" ? e.target.closest('#pane-catalog [role="tablist"] [role="tab"]') : null;
    if (!tab || e.altKey || e.ctrlKey || e.metaKey) return false;
    const tabs = tabsOf(tab.closest('[role="tablist"]'));
    const to = step(e.key, tabs.indexOf(tab), tabs.length);
    if (to < 0) return false;
    e.preventDefault();
    const next = tabs[to];
    const again = nameOf(next);
    if (next !== tab) next.click();                    // the page opens it and draws its tabs again
    const pane = doc().getElementById("pane-catalog");
    const put = () => { decorate(); const now = again && pane ? pane.querySelector('[role="tablist"] ' + again) : null; if (now) now.focus(); };
    put();
    root.setTimeout(put, 0);                            // an item's views load after the click: the focus goes back to the tab once they are drawn
    return true;
  }

  function init() {
    const d = doc();
    if (S.started || !d || typeof d.addEventListener !== "function") return false;
    S.started = true;
    d.addEventListener("click", onClick);
    d.addEventListener("keydown", onKey);
    const pane = d.getElementById("pane-catalog");
    if (pane && typeof root.MutationObserver === "function") {
      new root.MutationObserver(() => decorate()).observe(pane, {childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"]});
    }
    decorate();
    return true;
  }

  const api = Object.freeze({init: init, onClick: onClick, onKey: onKey, decorate: decorate, step: step, state: () => ({started: S.started}), BOX: BOX});
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.LibraryExt = api; init(); }
})(typeof self !== "undefined" ? self : this);
