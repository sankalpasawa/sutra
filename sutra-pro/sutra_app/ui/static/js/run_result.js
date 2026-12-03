/* run_result.js - the Result tab of a run that ran a program for real (patch P49, D464): what the real run left, shown first.

   result_view.js hands the Result tab to this file when the run's real_run receipt rows (/api/artifacts/groups `real_runs`) name a record
   (`run_output/<id>.json`). The record is read from /api/run-output, the copied result from /api/run-output/result (a text result in
   parts, never the whole of a large file at once) or shown by /api/run-output/view in a sandboxed frame (Markdown in the document reader
   of D455, HTML as a page with no scripts, a picture). Nothing here names an output type: the viewer follows the file's own kind.

   Pure core (no DOM): strings and plain objects in and out.

     RunResult.runsOf(runs)            the receipt rows that have a record, oldest first (the last is the latest)
     RunResult.pickRun(list, id)       the row to show: the one picked from "Earlier runs", else the latest
     RunResult.when(iso)               "27 Nov 2026, 05:20" of a recorded time; "" when it is not one
     RunResult.changeLine(rec)         "1 file created, nothing else changed"
     RunResult.tilde(rec, text)        text with the home folder written as ~, as the card's folder line has it
     RunResult.viewer(main)            "doc" | "page" | "image" | "picture" | "table" | "json" | "log" | "text" | "none"
     RunResult.sortRows(t, sort)       a table's rows by one column (numbers as numbers), {col, dir}
     RunResult.jsonTree(value, esc)    a JSON value as nested, collapsible HTML
     RunResult.html(m, esc)            the whole pane for a model {rec, row, list, part, sort, msg, q, files, cost}
     RunResult.WORDS                   every word the pane shows

   Glue: RunResult.pane(root, G, s, rows, runs) -> HTML for #rvbody; RunResult.install(root, G) wires the clicks once.
   A classic script with ONE global, RunResult; in node it is module.exports. */
(function (root) {
  "use strict";

  const LINK = /^run_output\/(rr-[\w.-]+)\.json$/;
  const SHOWN_ROWS = 500;            // table rows drawn at once (the rest: search, or Show more)
  const TREE_NODES = 3000;           // JSON nodes drawn before the tree stops
  const RENDER_CAP = 1048576;        // a document or a page larger than this is shown as text, in parts (run_output.json render_cap_bytes)
  const PICTURES = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
  const WORDS = {
    yours: "Your result",
    dryRun: "Dry run, nothing sent",          // D502: a real-data dry run read the real data and sent nothing; its record says "dry_run": true
    partial: "Your result, but it is partial",
    failed: "Ran, but it failed",
    unjudged: "Your result, not judged",
    several: "The run wrote these files",
    none: "The run finished and left no result file",
    opening: "Opening…",
    noRecord: "This result is in your folder; its record could not be read here.",
    open: "Open file",
    folder: "Show in folder",
    download: "Download",
    more: "Show more",
    all: "Show all",
    earlier: "Show the part before this",
    printed: "What the script printed",
    made: "How it was made",
    older: "Earlier runs",
    latest: "Latest run",
    madeOpen: "Open How it was made",
    errors: "Errors and warnings it printed",
    created: "What it created before it failed",
    notCopied: "This file is larger than 5 MB, so it is not shown here. It is in your folder.",
    notText: "This kind of file has no preview here. Open it, or show it in its folder.",
    search: "Search the rows shown",
    status: {passed: "Status: passed", partial: "Status: partial", failed: "Status: failed", not_judged: "Status: not judged"},
    cover: (k, total) => `Sorting and search cover the first ${Number(k).toLocaleString("en-US")} of ${Number(total).toLocaleString("en-US")} rows`,
    byAudit: "Summary written by Audit, who read the result.",
    byCode: "Summary written by code, from the run's record.",
    nothing: "It printed nothing.",
  };

  const str = x => typeof x === "string" && x ? x : "";
  const base = f => str(f).split("/").pop();
  const ext = f => { const m = /\.([a-z0-9]+)$/.exec(base(f).toLowerCase()); return m ? m[1] : ""; };
  const n = (x, one, many) => `${Number(x).toLocaleString("en-US")} ${x === 1 ? one : (many || one + "s")}`;
  const idOf = r => { const m = LINK.exec(str(r && r.run_output)); return m && str(r.id) === m[1] ? m[1] : ""; };

  function runsOf(runs) {
    return (runs || []).filter(r => r && idOf(r)).map((r, i) => ({r, i}))
      .sort((a, b) => str(a.r.t) < str(b.r.t) ? -1 : str(a.r.t) > str(b.r.t) ? 1 : a.i - b.i).map(x => x.r);
  }

  const pickRun = (list, id) => (list || []).find(r => r.id === id) || (list || [])[(list || []).length - 1] || null;

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function when(iso) {
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(str(iso));
    return m && MONTHS[+m[2] - 1] ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}, ${m[4]}:${m[5]}` : "";
  }

  function changeLine(rec) {
    const f = (rec && rec.files) || {}, c = k => (Array.isArray(f[k]) ? f[k].length : 0);
    const parts = [["created", c("created")], ["changed", c("changed")], ["deleted", c("deleted")]].filter(x => x[1]);
    if (!parts.length) return "nothing in the folder changed";
    const said = parts.map(([w, k]) => `${n(k, "file")} ${w}`).join(", ");
    return said + (parts.length === 1 ? ", nothing else changed" : "") + (rec.files_truncated ? " (the list is cut short)" : "");
  }

  // The home folder is what the record's folder has before the part its folder_shown writes after "~". A path under it reads "~/…", as on the
  // card; a longer name that only starts the same way (/home/ann2 for /home/ann) is left as written. No home in the record: text unchanged.
  function tilde(rec, text) {
    const full = str(rec && rec.folder), shown = str(rec && rec.folder_shown), t = str(text);
    if (shown[0] !== "~" || !full.endsWith(shown.slice(1))) return t;
    const home = full.slice(0, full.length - shown.length + 1);
    if (home.length < 2) return t;
    return t.split(home).map((piece, i) => i && !/^[\w.-]/.test(piece) ? "~" + piece : (i ? home : "") + piece).join("");
  }

  // The viewer of the copied main result, from the file itself: its extension and whether it is text. Never from an output type or name.
  function viewer(main) {
    if (!main || !main.copied) return "none";
    const e = ext(main.path), small = (main.size || 0) <= RENDER_CAP;
    if (!main.text) return PICTURES.has(e) ? "picture" : "none";
    if (e === "md" || e === "markdown") return small ? "doc" : "text";
    if (e === "html" || e === "htm") return small ? "page" : "text";
    if (e === "svg") return small ? "image" : "text";
    if (e === "csv" || e === "tsv") return "table";
    if (e === "json") return "json";
    return e === "log" ? "log" : "text";
  }

  function sortRows(t, sort) {
    if (!t || !sort || !(sort.col >= 0)) return t ? t.rows : [];
    const num = v => { const x = Number(String(v).replace(/,/g, "")); return String(v).trim() !== "" && Number.isFinite(x) ? x : null; };
    const dir = sort.dir === "desc" ? -1 : 1;
    return t.rows.map((r, i) => ({r, i})).sort((a, b) => {
      const x = a.r[sort.col] ?? "", y = b.r[sort.col] ?? "", nx = num(x), ny = num(y);
      const c = nx !== null && ny !== null ? nx - ny : String(x).localeCompare(String(y), "en", {numeric: true, sensitivity: "base"});
      return c ? c * dir : a.i - b.i;
    }).map(x => x.r);
  }

  function jsonTree(value, esc) {
    let left = TREE_NODES;
    const leaf = v => `<span class="rvj-${v === null ? "null" : typeof v}">${esc(JSON.stringify(v))}</span>`;
    const node = (v, key, depth) => {
      const k = key === null ? "" : `<span class="rvj-key">${esc(key)}</span>: `;
      if (left-- <= 0) return left === -1 ? '<div class="rvj-row">…</div>' : "";
      if (v === null || typeof v !== "object") return `<div class="rvj-row">${k}${leaf(v)}</div>`;
      const arr = Array.isArray(v), keys = arr ? v.map((_, i) => i) : Object.keys(v);
      if (!keys.length) return `<div class="rvj-row">${k}${arr ? "[]" : "{}"}</div>`;
      return `<details class="rvj"${depth < 1 ? " open" : ""}><summary>${k}${arr ? `[${n(keys.length, "item")}]` : `{${n(keys.length, "key")}}`}</summary>`
        + keys.map(x => node(v[x], arr ? null : String(x), depth + 1)).join("") + "</details>";
    };
    return `<div class="rvjson">${node(value, null, 0)}</div>`;
  }

  // ---- the pane ------------------------------------------------------------------------------------------------------------
  const p = (esc, t, cls) => `<p class="${cls || "rvnote"}">${esc(t)}</p>`;
  const lines = (esc, t) => str(t).split(/\r?\n/).filter(x => x.trim()).map(x => `<p>${esc(x)}</p>`).join("");
  const pre = (esc, t, cls) => `<pre class="rvtext${cls ? " " + cls : ""}">${esc(t)}</pre>`;

  function tableHTML(m, esc, table) {
    const part = m.part, sep = ext(m.rec.main_result.path) === "tsv" ? "\t" : ",";
    const whole = part.eof ? part.text : part.text.slice(0, part.text.lastIndexOf("\n") + 1);      // never half a row
    const t = table(whole, sep);
    if (!t) return pre(esc, part.text);
    const sort = m.sort || {}, rows = sortRows(t, sort).slice(0, SHOWN_ROWS);
    const total = part.eof ? t.total : Math.max((m.rec.main_result.lines || 0) - 1, t.total);
    const th = (c, i) => `<th aria-sort="${sort.col === i ? (sort.dir === "desc" ? "descending" : "ascending") : "none"}">`
      + `<button type="button" data-rvsort="${i}">${esc(c)}${sort.col === i ? (sort.dir === "desc" ? " ↓" : " ↑") : ""}</button></th>`;
    const tr = r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`;
    return `<div class="rvtools"><input type="search" class="rvq" data-rvq placeholder="${WORDS.search}" aria-label="${WORDS.search}">`
      + `<span class="rvnote" data-rvcount>${n(total, "row")} in the file${rows.length < total ? `; the first ${n(rows.length, "row")} shown` : ""}</span>`
      + (t.rows.length < total ? `<span class="rvnote rvcover">${WORDS.cover(t.rows.length, total)}</span>` : "") + "</div>"
      + `<div class="rvtable"><table><thead><tr>${t.head.map(th).join("")}</tr></thead><tbody>${rows.map(tr).join("")}</tbody></table></div>`;
  }

  function fileHTML(m, esc, table) {
    const main = m.rec.main_result, kind = viewer(main), q = `/api/run-output/view?id=${encodeURIComponent(m.rec.receipt)}${m.runQ}`;
    if (kind === "none") return p(esc, main && !main.copied ? WORDS.notCopied : WORDS.notText);
    if (kind === "doc") return `<iframe class="rvframe" title="${esc(base(main.path))}" sandbox="allow-scripts" src="${esc(q)}"></iframe>`;
    if (kind === "page" || kind === "image") return `<iframe class="rvframe" title="${esc(base(main.path))}" sandbox="" src="${esc(q)}"></iframe>`;
    if (kind === "picture") return `<div class="rvpic"><img alt="${esc(base(main.path))}" src="${esc(`/api/run-output/result?id=${encodeURIComponent(m.rec.receipt)}${m.runQ}`)}"></div>`;
    const part = m.part;
    if (!part || part.loading && !part.text) return p(esc, WORDS.opening);
    if (part.failed) return p(esc, WORDS.noRecord);
    const tail = kind === "log", size = n(main.size || 0, "byte");
    const moreBtn = part.eof && !(tail && part.from > 0) ? "" : `<div class="rvacts"><button type="button" data-rvmore="${tail ? "before" : "next"}">${tail ? WORDS.earlier : WORDS.more}</button>`
      + (tail ? "" : `<button type="button" data-rvmore="all">${WORDS.all}</button>`)
      + `<span class="rvnote">${tail ? "The end of the file" : "The first part"}: ${n(part.shown, "byte")} of ${size}${part.loading ? ", loading…" : ""}</span></div>`;
    let body;
    if (kind === "table") body = tableHTML(m, esc, table);
    else if (kind === "json" && part.eof) {
      try { body = jsonTree(JSON.parse(part.text), esc); } catch (e) { body = pre(esc, part.text); }
    } else body = pre(esc, part.text);
    return tail ? moreBtn + body : body + moreBtn;
  }

  function printedHTML(rec, esc, open) {
    const out = (rec.stdout || {}), err = (rec.stderr || {}), bad = rec.status === "failed";
    const cut = x => x.truncated ? p(esc, `The last lines of ${n(x.lines_total || 0, "line")}.`) : "";
    const one = `${n(out.lines_total || 0, "line")}` + (err.lines_total ? `, ${n(err.lines_total, "line")} of errors or warnings` : ", no errors");
    return `<details class="rvmore" data-key="rv-printed"${open ? " open" : ""}><summary><b>${WORDS.printed}</b><span>${esc(one)}</span></summary>`
      + (str(out.tail) ? pre(esc, out.tail) + cut(out) : p(esc, WORDS.nothing))
      + (str(err.tail) ? p(esc, WORDS.errors) + pre(esc, err.tail, bad ? "rverr" : "") + cut(err) : "") + "</details>";
  }

  function madeHTML(m, esc) {
    const rec = m.rec, sum = rec.summary || {}, files = m.files || [];
    const secs = (Date.parse(rec.ended_at) - Date.parse(rec.started_at)) / 1000;
    const bits = [n(files.length, "file") + " built", `checked by ${sum.by === "audit" ? "Audit" : "code"}`,
      Number.isFinite(secs) && secs >= 0 ? `ran for ${n(Math.round(secs), "second")}` : "", str(m.cost)].filter(Boolean);
    return `<details class="rvmore" data-key="rv-made"><summary><b>${WORDS.made}</b><span>${esc(bits.join(", "))}</span></summary>`
      + p(esc, `Command: ${(rec.command || []).join(" ")}`)
      + (files.length ? `<ul class="rvfiles">${files.map(f => `<li><button type="button" class="slink" data-view="file:${esc(f)}">${esc(f)}</button></li>`).join("")}</ul>` : "")
      + `<div class="rvacts"><button type="button" data-view="team">${WORDS.madeOpen}</button></div></details>`;
  }

  function olderHTML(m, esc) {
    const list = m.list || [];
    if (list.length < 2) return "";
    const latest = list[list.length - 1], cur = m.row;
    const item = r => `<li><button type="button" class="slink" data-rr="${esc(r.id)}"${r === cur ? ' aria-current="true"' : ""}>${esc(when(r.t) || r.id)}</button>`
      + `<span class="rvnote">${esc(r === latest ? WORDS.latest : "")}${r.exit === 0 ? "" : " failed"}${str(r.result) ? " · " + esc(base(r.result)) : ""}</span></li>`;
    return `<details class="rvmore" data-key="rv-older"><summary><b>${WORDS.older}</b><span>${esc(n(list.length - 1, "earlier run"))}</span></summary>`
      + `<ul class="rvfiles">${list.slice().reverse().map(item).join("")}</ul></details>`;
  }

  function fileNames(rec, key) {
    return ((rec.files || {})[key] || []).map(x => str(x && x.path)).filter(Boolean);
  }

  function html(m, esc, table) {
    const rec = m.rec;
    if (!rec || rec.schema !== "run-output/1") return p(esc, m.loading ? WORDS.opening : WORDS.noRecord);
    const main = rec.main_result, failed = rec.status === "failed", hits = rec.results || [];
    const latest = !m.list || m.row === m.list[m.list.length - 1];
    const kick = failed ? WORDS.failed : main ? (rec.status === "partial" ? WORDS.partial : rec.status === "not_judged" ? WORDS.unjudged : WORDS.yours) : hits.length > 1 ? WORDS.several : WORDS.none;
    const reason = rec.timed_out ? "It was stopped at the time limit." : `It ended with exit code ${rec.exit}.`;      // code's own facts
    const title = failed ? reason : main ? base(main.path) : hits.length > 1 ? n(hits.length, "file") : "";
    const where = `In ${str(rec.folder_shown) || str(rec.folder)}`, at = when(rec.ended_at);
    const acts = `<div class="rvacts">${main ? `<button type="button" data-rvact="open">${WORDS.open}</button>` : ""}`
      + `<button type="button" data-rvact="folder">${WORDS.folder}</button>`
      + (main && main.copied ? `<a class="rvbtn" href="${esc(`/api/run-output/result?download=1&id=${encodeURIComponent(rec.receipt)}${m.runQ}`)}" download="${esc(base(main.path))}">${WORDS.download}</a>` : "")
      + "</div>" + (str(m.msg) ? p(esc, m.msg, "rvmsg") : "");
    const card = `<section class="rvcard${failed ? " rvfail" : ""}"><p class="rvkick">${rec.dry_run === true ? esc(WORDS.dryRun) + ": " : ""}${esc(kick)}${latest ? "" : " (an earlier run)"}</p>`
      + (title ? `<h2>${esc(title)}</h2>` : "")
      + p(esc, [where, changeLine(rec), at].filter(Boolean).join(" · ")) + acts + "</section>";
    // the status is code's (the exit code, the plan's expect, the items' verdicts), on a line of its own; the summary stays as written,
    // but for the home folder, shown as ~ like the card's folder line
    const said = rec.summary && tilde(rec, rec.summary.text);
    const sum = `<section class="rvsum2"><p class="rvstatus">${WORDS.status[rec.status] || ""}</p>`
      + (said ? `${lines(esc, said)}<small>${rec.summary.by === "audit" ? WORDS.byAudit : WORDS.byCode}</small>` : "") + "</section>";
    let body = "";
    if (failed) {
      const err = str((rec.stderr || {}).tail), made = fileNames(rec, "created").concat(fileNames(rec, "changed"));
      body = (err ? pre(esc, err, "rverr") : "")
        + (made.length ? `<h3 class="rvh">${WORDS.created}</h3><ul class="rvfiles">${made.map(f => `<li>${esc(f)}</li>`).join("")}</ul>` : "");
    } else if (main) body = fileHTML(m, esc, table);
    else if (hits.length > 1) body = `<ul class="rvfiles">${hits.map(f => `<li>${esc(f)}</li>`).join("")}</ul>`;
    return card + sum + body + printedHTML(rec, esc, !failed && !main) + madeHTML(m, esc) + olderHTML(m, esc);
  }

  // ---- the page glue. State lives here; the pane is HTML painted by the page's own paint() on every poll. ---------------------
  const R = {recs: new Map(), parts: new Map(), pick: "", sort: {}, msg: "", q: "", wired: false, key: ""};

  function getJSON(win, url) {
    return win.fetch(url, {cache: "no-store"}).then(r => r.ok ? r.json() : Promise.reject(r.status));
  }

  function record(win, G, id, again) {
    const k = id + "|" + G.runQ(), hit = R.recs.get(k);
    if (hit) return hit;
    const entry = {loading: true};
    R.recs.set(k, entry);
    getJSON(win, `/api/run-output?id=${encodeURIComponent(id)}${G.runQ()}`).then(rec => { entry.rec = rec; }, () => { entry.failed = true; })
      .then(() => { entry.loading = false; again(); });
    return entry;
  }

  // One more part of the copied text result: "next" after what is shown, "before" it (a log is read from its end), "all" the rest, part by part.
  function load(win, G, rec, how, again) {
    const id = rec.receipt, k = id + "|" + G.runQ(), size = (rec.main_result || {}).size || 0;
    let part = R.parts.get(k);
    if (!part) { part = {text: "", from: 0, to: 0, shown: 0, eof: false, loading: false}; R.parts.set(k, part); }
    if (part.loading || (how !== "before" && part.eof && part.shown) || (how === "before" && part.from <= 0 && part.shown)) return part;
    const cap = 262144, tailFirst = how === "tail";
    const offset = how === "before" ? Math.max(0, part.from - cap) : tailFirst ? Math.max(0, size - cap) : part.to;
    const limit = how === "before" ? part.from - offset : cap;
    part.loading = true;
    getJSON(win, `/api/run-output/result?id=${encodeURIComponent(id)}&offset=${offset}&limit=${limit}${G.runQ()}`).then(got => {
      if (how === "before") { part.text = got.text + part.text; part.from = got.offset; }
      else { part.text += got.text; if (!part.shown) part.from = got.offset; part.to = got.next; part.eof = !!got.eof; }
      part.shown = part.to - part.from;
    }, () => { part.failed = true; }).then(() => {
      part.loading = false;
      again();
      if (how === "all" && !part.eof && !part.failed) load(win, G, rec, "all", again);
    });
    return part;
  }

  function cost(s) {
    return Number.isFinite(s && s.spent) && s.spent > 0 ? `${n(s.spent, "work credit")} used by the whole run` : "";
  }

  function pane(win, G, s, rows, runs, table) {
    const list = runsOf(runs), row = pickRun(list, R.pick);
    if (!row) return "";
    const again = () => { if (typeof win.renderSimple === "function" && R.last) win.renderSimple(R.last); };
    R.last = s;
    const key = row.id + "|" + G.runQ();
    if (key !== R.key) { R.key = key; R.sort = {}; R.msg = ""; R.q = ""; }
    const entry = record(win, G, row.id, again), rec = entry.rec;
    let part = null;
    if (rec && ["table", "json", "log", "text"].includes(viewer(rec.main_result)) && rec.status !== "failed")
      part = R.parts.get(key) || load(win, G, rec, viewer(rec.main_result) === "log" ? "tail" : "next", again);
    return html({rec, loading: entry.loading, row, list, part, sort: R.sort, msg: R.msg, runQ: G.runQ(),
      files: (rows || []).map(r => r.file), cost: cost(s)}, G.esc, table);
  }

  // The search box filters the rows already drawn, in place: the pane is not painted again, so the box keeps its focus.
  function filter(doc) {
    const box = doc.querySelector("#rvbody [data-rvq]");
    if (!box) return;
    if (box.value !== R.q && doc.activeElement !== box) box.value = R.q;
    const q = R.q.trim().toLowerCase(), trs = doc.querySelectorAll("#rvbody .rvtable tbody tr");
    let shown = 0;
    trs.forEach(tr => { const hit = !q || tr.textContent.toLowerCase().includes(q); tr.hidden = !hit; if (hit) shown++; });
    const count = doc.querySelector("#rvbody [data-rvcount]");
    if (count) { if (!count.dataset.all) count.dataset.all = count.textContent; count.textContent = q ? `${n(shown, "row")} of those shown match` : count.dataset.all; }
  }

  function install(win, G) {
    const d = win && win.document, body = d && d.getElementById("rvbody");
    if (R.wired || !body) return false;
    R.wired = true;
    const again = () => { if (typeof win.renderSimple === "function" && R.last) win.renderSimple(R.last); };
    const current = () => { const e = R.recs.get(R.key); return e && e.rec; };
    body.addEventListener("click", e => {
      const t = e.target && e.target.closest && e.target.closest("[data-rr],[data-rvact],[data-rvmore],[data-rvsort]");
      if (!t) return;
      const rec = current();
      if (t.dataset.rr) { R.pick = t.dataset.rr; return again(); }
      if (t.dataset.rvsort) {
        const col = +t.dataset.rvsort;
        R.sort = {col, dir: R.sort.col === col && R.sort.dir !== "desc" ? "desc" : "asc"};
        return again();
      }
      if (!rec) return;
      if (t.dataset.rvmore) return void load(win, G, rec, t.dataset.rvmore, again);
      const act = t.dataset.rvact === "open" ? "/api/run-output/open" : "/api/run-output/folder";      // both named in full: the route-table contract test reads them here
      win.fetch(`${act}?x=1${G.runQ()}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({id: rec.receipt})})
        .then(r => r.json().catch(() => ({}))).then(a => { R.msg = a && a.ok ? "" : str(a && a.error) || "The computer could not open it."; },
          () => { R.msg = "The app is not responding."; }).then(again);
    });
    body.addEventListener("input", e => {
      if (!(e.target && e.target.matches && e.target.matches("[data-rvq]"))) return;
      R.q = e.target.value;
      filter(d);
    });
    return true;
  }

  const RunResult = {WORDS, SHOWN_ROWS, RENDER_CAP, runsOf, pickRun, when, changeLine, tilde, viewer, sortRows, jsonTree, html, pane, filter, install, _state: R};
  if (typeof module === "object" && module !== null && module.exports) module.exports = RunResult;
  else root.RunResult = RunResult;
})(typeof window !== "undefined" ? window : globalThis);
