// What the audit DOES to a page before it measures it, and what it asserts about it. Pure: no Chrome, no I/O. cdp.mjs runs these against a
// real tab; src/__tests__/layout-steps.test.ts proves the grammar and the page lists with hand-made input.
//
// A still page hides most of the app (an open menu, an expanded row, the Session view of a chat, a form behind a button). An INTERACTION is a
// named route plus an ordered list of steps that opens what the page hides; the audit then measures the open state. Every step is READ-ONLY by
// construction: a click that makes the app write is failed by the guard in cdp.mjs and the run fails with it.
//
//   { click: TARGET }                  a real mouse click at the centre of the element (scrolled into view first)
//   { hover: TARGET }                  a real mouse move onto it (the rail's hover-peek opens on this)
//   { type: { into: TARGET, text } }   click the field, then insert the text (input events fire; nothing is sent until the app sends it)
//   { wait: ms }                       a plain pause (the app's own timers; fetched content is waited for by the click that needs it)
//   any step may add `unless: 'css'`: it is skipped when that selector matches something on the page (a chat that is open at one width and closed at another)
//
//   TARGET = 'css selector'
//          | { role, name, within?, nth?, contains?, at? }   an element of that ARIA role whose accessible name is exactly `name` (`contains: true`: includes it)
//          | { text, within?, nth?, at? }                    the element whose own text is exactly `text`
//          `at: { x, y }` clicks or hovers that point inside the element, from its top-left corner, instead of its centre
//
// A target that is not there (after a wait of up to 4s for the app to draw it) or is covered by something else is a FAILED STEP, reported as an
// `interaction-failed` finding: a step that silently does nothing would let the audit pass while measuring the wrong page.
//
// ONE kind of state cannot be reached read-only: what a screen shows AFTER a write (the project that is made while its first request was refused).
// An interaction that needs it names `scopes: ['<file>', ...]`, files of src/test/fixtures/layout-scopes/. A scope is the ONLY place a write is allowed, and
// only for the page of that interaction: it lists the writes the fixture server may answer (`{ status, body }` for each `METHOD /path`) and the reads whose
// answer differs there. Every other write, on every other page, in every other state, is refused as before (the guard in cdp.mjs and the fixture server), and
// a live server never gets one (interactions are not run against it).

const ROLES = {
  button: 'button, [role="button"], summary',
  link: 'a[href]',
  tab: '[role="tab"]',
  menuitem: '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]',
  option: '[role="option"]',
  checkbox: 'input[type="checkbox"], [role="checkbox"]',
  switch: '[role="switch"]',
  radio: 'input[type="radio"], [role="radio"]',
  navigation: 'nav, [role="navigation"]',
  textbox: 'input:not([type]), input[type="text"], input[type="search"], textarea, [role="textbox"], [role="searchbox"]',
}

export const STEP_KINDS = ['click', 'hover', 'type', 'wait']

/** The selector a role stands for (an unknown role is matched as `[role="<role>"]`). */
export const roleSelector = (role) => ROLES[role] ?? `[role="${role}"]`

export const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE']

/** How a request is named in a scope and in the guard: `POST /api/teams` (the method and the path; the query string is not part of it). `url` may be absolute. */
export function writeKey(method, url) {
  let path = String(url)
  try {
    path = new URL(path, 'http://layout.invalid').pathname
  } catch {
    path = path.split('?')[0]
  }
  return `${String(method).toUpperCase()} ${path}`
}

/** The findings for the writes a page's scope allows but the page did not make exactly once (`allowed` is the fixture server's log of the writes it answered). A scope exists
 *  so a page can reach the state AFTER a write; when the page did not make each write, what was measured is some other state. */
export function unmadeWrites(keys, allowed) {
  const out = []
  for (const key of keys) {
    const made = allowed.filter((a) => writeKey(a.method, a.url) === key).length
    if (made !== 1) {
      out.push({ rule: 'write-not-made', selector: key, detail: `the scope of this page allows ${key} once and the page made it ${made} time(s): the state measured is not the one after the write`, severity: 'error' })
    }
  }
  return out
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Every problem with a scope (the parsed JSON of one scope file) as a sentence; [] means it is well formed. `name` is only for the sentence. */
export function validateScope(scope, name = 'scope') {
  const at = `scope ${name}`
  if (!isObject(scope)) return [`${at}: expected an object of { writes, reads }`]
  const problems = []
  for (const k of Object.keys(scope)) if (k !== 'writes' && k !== 'reads') problems.push(`${at}: unknown key ${JSON.stringify(k)} (writes, reads)`)
  const writes = scope.writes ?? {}
  const reads = scope.reads ?? {}
  if (!isObject(writes)) problems.push(`${at}: writes is an object of { "METHOD /api/path": { status, body } }`)
  else {
    for (const [key, answer] of Object.entries(writes)) {
      const m = /^([A-Z]+) (\/api\/[^\s?]*)$/.exec(key)
      if (!m || !WRITE_METHODS.includes(m[1])) problems.push(`${at}: write ${JSON.stringify(key)} is not "<${WRITE_METHODS.join('|')}> /api/<path>" (no query string)`)
      if (!(isObject(answer) && Number.isInteger(answer.status) && ((answer.status >= 200 && answer.status < 300) || (answer.status >= 400 && answer.status < 500)) && 'body' in answer)) problems.push(`${at}: write ${JSON.stringify(key)} answers { status: 2xx or 4xx, body }`)
    }
  }
  if (!isObject(reads)) problems.push(`${at}: reads is an object of { "/api/url": body }`)
  else {
    for (const key of Object.keys(reads)) {
      if (!key.startsWith('/api/')) problems.push(`${at}: read ${JSON.stringify(key)} is not an /api/ url`)
      if (key.includes('*') && key.indexOf('*') !== key.length - 1) problems.push(`${at}: read ${JSON.stringify(key)} may end in * (a prefix), nowhere else`)
    }
  }
  return problems
}

const isTarget = (t) => (typeof t === 'string' && t.trim() !== '') || (t !== null && typeof t === 'object' && !Array.isArray(t) && ((typeof t.role === 'string' && typeof t.name === 'string') || typeof t.text === 'string'))

/** Every problem with a step list as a sentence; [] means it is well formed. */
export function validateSteps(steps) {
  if (!Array.isArray(steps)) return ['steps must be an array']
  const problems = []
  steps.forEach((s, i) => {
    const at = `step ${i + 1}`
    if (s === null || typeof s !== 'object' || Array.isArray(s)) return void problems.push(`${at} is not an object`)
    const kinds = Object.keys(s).filter((k) => STEP_KINDS.includes(k))
    if (kinds.length !== 1 || Object.keys(s).filter((k) => k !== 'unless').length !== 1) return void problems.push(`${at} must have exactly one of ${STEP_KINDS.join(', ')}`)
    if ('unless' in s && !(typeof s.unless === 'string' && s.unless.trim() !== '')) problems.push(`${at}: unless is a CSS selector`)
    const kind = kinds[0]
    if (kind === 'wait' && !(Number.isFinite(s.wait) && s.wait >= 0 && s.wait <= 10000)) problems.push(`${at}: wait is a number of ms, 0 to 10000`)
    if ((kind === 'click' || kind === 'hover') && !isTarget(s[kind])) problems.push(`${at}: ${kind} needs a selector, { role, name } or { text }`)
    if (kind === 'type' && !(s.type && isTarget(s.type.into) && typeof s.type.text === 'string' && s.type.text !== '')) problems.push(`${at}: type needs { into: TARGET, text }`)
  })
  return problems
}

const describeTarget = (t) => {
  if (typeof t === 'string') return t
  const tail = `${t.nth ? ` #${t.nth + 1}` : ''}${t.within ? ` in ${t.within}` : ''}${t.at ? ` at ${t.at.x},${t.at.y}` : ''}`
  return t.role ? `${t.role} "${t.name}"${tail}` : `text "${t.text}"${tail}`
}

/** One step as a short sentence, for a report: `click button "Start from this"`. */
export function describeStep(step) {
  const base = describeKind(step)
  return 'unless' in step ? `${base} unless ${step.unless}` : base
}

function describeKind(step) {
  if ('wait' in step) return `wait ${step.wait}ms`
  if ('type' in step) return `type "${step.type.text}" into ${describeTarget(step.type.into)}`
  const kind = 'click' in step ? 'click' : 'hover'
  return `${kind} ${describeTarget(step[kind])}`
}

/** The target of a click / hover / type step. */
export const targetOf = (step) => ('click' in step ? step.click : 'hover' in step ? step.hover : step.type.into)

/** Runs INSIDE the page (shipped as source text, so it references nothing outside its body): finds the element a target names, scrolls it to the
 *  middle of the view and answers where to click. `{ ok: true, x, y, tag, name }` or `{ ok: false, reason }`. */
export function locate(target, roles) {
  const collapse = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const shown = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return false
    const cs = getComputedStyle(el)
    return cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[hidden], [inert]')
  }
  const nameOf = (el) => {
    const label = el.getAttribute('aria-label')
    if (label) return collapse(label)
    const by = el.getAttribute('aria-labelledby')
    if (by) {
      const text = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ')
      if (collapse(text)) return collapse(text)
    }
    if (el.matches('input[type="radio"], input[type="checkbox"]') && el.labels.length) return collapse(el.labels[0].textContent)
    if (el.matches('input, textarea')) return collapse(el.getAttribute('placeholder') || el.getAttribute('title') || '')
    return collapse(el.textContent) || collapse(el.getAttribute('title') || '')
  }
  const ownText = (el) => collapse(Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' '))
  const scope = typeof target === 'object' && target.within ? document.querySelector(target.within) : document
  if (!scope) return { ok: false, reason: `nothing matches "${target.within}"` }
  let matches
  if (typeof target === 'string') {
    try {
      matches = Array.from(scope.querySelectorAll(target))
    } catch {
      return { ok: false, reason: `"${target}" is not a valid selector` }
    }
  } else if (target.role) {
    const sel = roles[target.role] ?? `[role="${target.role}"]`
    matches = Array.from(scope.querySelectorAll(sel)).filter((el) => (target.contains ? nameOf(el).includes(target.name) : nameOf(el) === target.name))
  } else {
    matches = Array.from(scope.querySelectorAll('*')).filter((el) => ownText(el) === target.text)
  }
  matches = matches.filter(shown)
  const el = matches[(typeof target === 'object' && target.nth) || 0]
  if (!el) return { ok: false, reason: matches.length ? `only ${matches.length} match(es)` : 'not on the page' }
  el.scrollIntoView({ block: 'center', inline: 'center' })
  const r = el.getBoundingClientRect()
  const point = typeof target === 'object' ? target.at : null // a point inside the element, from its top-left (the rail's peek opens at its left edge)
  const x = Math.round(r.left + (point ? point.x : r.width / 2))
  const y = Math.round(r.top + (point ? point.y : r.height / 2))
  const at = document.elementFromPoint(x, y)
  // the box of a choice in a row (.k-sg) is not drawn: its label is what a person sees and presses
  const covered = !at || !(el === at || el.contains(at) || at.contains(el) || Array.from(el.labels || []).some((l) => l.contains(at)))
  const tag = (e) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')
  if (covered) return { ok: false, covered: true, reason: `covered by ${at ? tag(at) : 'nothing (off screen)'} at ${x},${y}` }
  return { ok: true, x, y, tag: tag(el) }
}

/** The expression CDP evaluates to locate `target`. */
export const locateExpression = (target) => `(${locate.toString()})(${JSON.stringify(target)}, ${JSON.stringify(ROLES)})`

/** The expression for one assertion: `expr` is a JavaScript expression that may read `ctx` ({ theme, width, state }); it passes when it is `true`. */
export const assertionExpression = (expr, ctx) => `((ctx) => (${expr}))(${JSON.stringify(ctx)})`

/** What one evaluated assertion says: null when it passed, else the detail. A string result is the detail; anything but `true` fails. */
export function assertionDetail(value) {
  if (value === true) return null
  if (typeof value === 'string' && value !== '') return value
  return `evaluated to ${JSON.stringify(value) ?? 'undefined'}, not true`
}

/** The pages one state audits, as { label, route, storage, steps, assertions }:
 *    - every plain route (config.routes, plus config.emptyRoutes in the empty state), at first paint;
 *    - every interaction whose `states` include this state (all of them when it names none).
 *  `label` is what the report prints and the baseline keys on (the route, or `route [name]` for an interaction). `pinned` (LAYOUT_ROUTES) keeps only
 *  the pages whose label or route it names; a name that matches no page is a plain route of its own (a live server's route the config does not
 *  list). `only: 'interactions'` (LAYOUT_ONLY) drops the plain routes. A live server gets plain routes only: interactions, assertions and scopes (the only
 *  place a write is ever allowed) are written against the fixtures, so a live run can never carry a write. */
export function pagesOf(cfg, { state, live = false, pinned = null, only = null }) {
  const plain = (route) => ({ label: route, route, storage: {}, scopes: [], steps: [], assertions: live ? [] : (cfg.assertions?.[route] ?? []).filter((a) => a.when !== 'after-steps'), after: [] })
  const routes = state === 'empty' ? [...cfg.routes, ...cfg.emptyRoutes] : cfg.routes
  const all = only === 'interactions' ? [] : routes.map(plain)
  if (!live) {
    for (const it of cfg.interactions ?? []) {
      if (!(it.states ?? ['full', 'empty']).includes(state)) continue
      all.push({ label: `${it.route} [${it.name}]`, route: it.route, storage: it.storage ?? {}, scopes: it.scopes ?? [], steps: it.steps, assertions: [], after: it.assertions ?? [] })
    }
  }
  if (!pinned) return all
  const out = []
  for (const name of pinned) {
    const hits = all.filter((p) => p.label === name || p.route === name)
    for (const p of hits.length ? hits : [plain(name)]) if (!out.includes(p)) out.push(p)
  }
  return out
}
