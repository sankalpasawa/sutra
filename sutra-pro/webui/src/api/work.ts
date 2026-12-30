/** Work: everything you asked for, in one list (it is there while SUTRA_WORK_V1 is on; else every path is a 404).
 *
 *    GET /api/work?tag=&q=&state=&limit=&offset=  the rows, newest first; at most 200 at a time
 *    GET /api/work/count?tag=&q=&state=           {total, states, usd, since}: over all pages; the last three do not look at `state`
 *    GET /api/work/tags                           the tags in use, most used first
 *    PUT /api/work/{kind}/{id}/tags {tags}        replaces the tags of one item; needs the token
 *    GET /api/projects/{id}/summary               how a project of several teams went, in the server's sentences
 *
 *  The mappers keep what the server sent and invent nothing. */
import { isTeamId, projectRoute, teamRoute } from '../lib/routes'
import { api, ApiError } from './client'

/* ---------------- what the screen draws ---------------- */

export type WorkKind = 'task' | 'project'
/** The four states an owner tells apart. */
export type WorkState = 'live' | 'ask' | 'done' | 'stopped'
export const WORK_STATES: readonly WorkState[] = ['live', 'ask', 'done', 'stopped']

export interface WorkItem {
  /** `kind:id`: unique across tasks and projects. */
  key: string
  kind: WorkKind
  id: string
  title: string
  /** What you wrote, at most REQUEST_MAX characters; '' when the row has none (a project of several teams). */
  request: string
  status: string
  /** The server's owner words for the status. */
  statusWord: string
  state: WorkState
  /** A task's team (its org unit name, else its team id). A project has none. */
  team: string
  /** A task's team id; '' for a project or a row the server sent without a valid one. */
  dept: string
  /** Its team was merged into another one. */
  archived: boolean
  /** Its project was deleted or its team merged away: it can not be opened, and it takes no new work. */
  gone: boolean
  createdAt: string
  startedAt: string | null
  endedAt: string | null
  /** A project's: how long its teams were at work, without the waits, as its own page says it. A task has none. */
  minutes: number | null
  /** At API prices; null when nothing was reported. */
  usd: number | null
  /** The points of what you asked for that are still open; 0 when none is, and when the record does not say. */
  openPoints: number
  tags: string[]
  /** The React route that opens it: a task opens its team's page (`/team/:deptId`), a project its plan page; null when the
   *  task names no valid team. */
  route: string | null
}

export interface WorkTag {
  tag: string
  count: number
}

export interface WorkFilter {
  q: string
  tag: string
  state: WorkState | ''
}

/** The whole list in figures, for the words and the tag in use. */
export interface WorkTotals {
  /** Rows over all pages, with the state picked. */
  total: number
  states: Record<WorkState, number>
  usd: number
  /** When the first of them was asked for. */
  since: string | null
}

export interface WorkSummaryStep {
  name: string
  state: string
  stateWord: string
  /** "5 credits", "about $1.10", "2 tries": only the facts the server reported. */
  facts: string[]
}

export interface WorkSummary {
  projectId: string
  title: string
  statusWord: string
  /** The server's plain sentences, in its order. */
  lines: string[]
  steps: WorkSummaryStep[]
}

/* ---------------- the server's rules, mirrored ---------------- */

/** The router's page cap. */
export const WORK_LIMIT_MAX = 200
/** The most of a request that a row carries: one of this length is cut. */
export const REQUEST_MAX = 2000
/** A tag is 1..30 characters and an item has at most 8. */
export const TAG_MAX = 30
export const TAGS_PER_ITEM = 8

/** The server's words for every status, for a row that has none. */
export const STATUS_WORDS: Readonly<Record<string, string>> = {
  blocked: 'Waiting for another step',
  queued: 'Waiting to start',
  starting: 'Starting',
  running: 'Working',
  waiting_user: 'Waiting for your answer',
  done: 'Done',
  done_with_open_items: 'Done, with some things left open',
  stopped: 'Stopped',
  crashed: 'Did not finish',
  cancelled: 'Cancelled',
  planning: 'Planning',
  awaiting_approval: 'Waiting for your answer',
  reviewing: 'Being checked',
  failed: 'Could not finish',
}

const STATE: Readonly<Record<string, WorkState>> = {
  blocked: 'live',
  queued: 'live',
  starting: 'live',
  running: 'live',
  planning: 'live',
  reviewing: 'live',
  waiting_user: 'ask',
  awaiting_approval: 'ask',
  done: 'done',
  done_with_open_items: 'done',
}

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** A wire value as one clean line: control characters and runs of spaces collapsed. */
function line(v: unknown): string {
  const s = typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0
}

/** The server's sentences name the app "Sutra" in three fixed phrases. The product is
 *  Sutra Pro, so those phrases, and only those, say so. A title or a reason inside a sentence is left as it is. */
export function productName(sentence: string): string {
  return sentence.replace(/\bSutra (?=was closed|answered|could not check)/g, 'Sutra Pro ')
}

/* ---------------- mappers ---------------- */

export function mapWorkItem(row: unknown): WorkItem | null {
  if (!isObj(row)) return null
  const kind: WorkKind | null = row.kind === 'task' || row.kind === 'project' ? row.kind : null
  const id = line(row.id)
  if (!kind || !id) return null
  const status = line(row.status)
  const dept = kind === 'task' && isTeamId(line(row.dept)) ? line(row.dept) : ''
  return {
    key: `${kind}:${id}`,
    kind,
    id,
    title: line(row.title) || 'Untitled',
    request: typeof row.request === 'string' ? row.request.trim() : '',
    status,
    statusWord: line(row.status_word) || STATUS_WORDS[status] || status,
    state: STATE[status] ?? 'stopped',
    team: kind === 'task' ? line(row.team) : '',
    dept,
    archived: row.archived === true,
    gone: row.archived === true || row.deleted === true,
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
    startedAt: typeof row.started_at === 'string' && row.started_at ? row.started_at : null,
    usd: typeof row.usd === 'number' && Number.isFinite(row.usd) && row.usd > 0 ? row.usd : null,
    openPoints: count(row.open_points),
    endedAt: typeof row.ended_at === 'string' && row.ended_at ? row.ended_at : null,
    minutes: kind === 'project' && typeof row.minutes === 'number' ? row.minutes : null,
    tags: Array.isArray(row.tags) ? row.tags.map(line).filter(Boolean) : [],
    route: kind === 'project' ? projectRoute(id) : dept ? teamRoute(dept) : null,
  }
}

/** GET /api/work rows, in the server's order (newest first), each item once. */
export function mapWorkItems(rows: unknown): WorkItem[] {
  const seen = new Set<string>()
  const out: WorkItem[] = []
  for (const row of Array.isArray(rows) ? rows : []) {
    const item = mapWorkItem(row)
    if (item && !seen.has(item.key)) {
      seen.add(item.key)
      out.push(item)
    }
  }
  return out
}

/** GET /api/work/tags, in the server's order (most used first). */
export function mapWorkTags(rows: unknown): WorkTag[] {
  const out: WorkTag[] = []
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!isObj(row)) continue
    const tag = line(row.tag)
    if (tag) out.push({ tag, count: count(row.count) })
  }
  return out
}

/** GET /api/projects/{id}/summary. The sentences are the server's; a step says only what the server reported. */
export function mapWorkSummary(raw: unknown): WorkSummary {
  const s = isObj(raw) ? raw : {}
  const steps = (Array.isArray(s.steps) ? s.steps : []).filter(isObj).map((st): WorkSummaryStep => {
    const calls = count(st.calls)
    const tries = count(st.tries)
    const usd = typeof st.usd === 'number' && Number.isFinite(st.usd) ? st.usd : null
    const facts: string[] = []
    if (calls > 0) facts.push(`${calls} ${calls === 1 ? 'credit' : 'credits'}`)
    if (usd !== null) facts.push(`about $${usd.toFixed(2)}`)
    if (tries > 1) facts.push(`${tries} tries`)
    return { name: line(st.name) || 'A step', state: line(st.state), stateWord: line(st.state_word), facts }
  })
  return {
    projectId: line(s.project_id),
    title: line(s.title),
    statusWord: line(s.status_word),
    lines: (Array.isArray(s.lines) ? s.lines : []).map(line).filter(Boolean).map(productName),
    steps,
  }
}

/* ---------------- tags: the owner's words ---------------- */

const TAG_FIRST = /^[\p{L}\p{N}]/u
const TAG_CHARS = /^[\p{L}\p{N} _‌‍-]+$/u

const collapse = (s: string): string => s.split(/\s+/).filter(Boolean).join(' ')

/** "cafe, Weekly menu" -> ["cafe", "Weekly menu"]: split at commas, spaces collapsed, empties dropped. */
export function tagsFromText(text: string): string[] {
  return String(text ?? '')
    .split(',')
    .map(collapse)
    .filter(Boolean)
}

/** A tag as the server keeps it: spaces collapsed, lower case. */
export function normalizeTag(typed: string): string {
  return collapse(typed).toLowerCase()
}

/** The server's format rule for one kept tag, or null when it passes. The server also refuses a tag
 *  that looks like a key, a token or a password, or that holds a hidden character; only it can say that. */
export function tagProblem(tag: string): string | null {
  const n = [...tag].length
  if (n < 1 || n > TAG_MAX || !TAG_FIRST.test(tag) || !TAG_CHARS.test(tag)) {
    return `A tag is 1 to ${TAG_MAX} letters, digits, spaces, dashes or underscores.`
  }
  return null
}

/** Check a set of typed tags as the server will. `typed` is what to send, as the owner typed it: the
 *  server looks for the shape of a key before it lower-cases, so it must see the typed text. `tags` is
 *  what the server will keep: lower case, unique, sorted. */
export function checkTags(typed: string[]): { typed: string[]; tags: string[]; error: string | null } {
  const send: string[] = []
  const kept: string[] = []
  for (const raw of typed) {
    const t = collapse(raw)
    if (!t) continue
    const tag = t.toLowerCase()
    const problem = tagProblem(tag)
    if (problem) return { typed: [], tags: [], error: problem }
    if (!kept.includes(tag)) {
      kept.push(tag)
      send.push(t)
    }
  }
  if (kept.length > TAGS_PER_ITEM) {
    return { typed: [], tags: [], error: `An item can have at most ${TAGS_PER_ITEM} tags.` }
  }
  return { typed: send, tags: [...kept].sort(), error: null }
}

/* ---------------- plain words for a failure ---------------- */

const UNREACHABLE = 'Sutra Pro could not be reached. Check that it is still open.'

/** Why a tag save failed. `ApiError` carries no body, so a refusal (422) says the rules instead of the server's sentence. */
export function tagSaveErrorWords(err: unknown): string {
  if (!(err instanceof ApiError)) return UNREACHABLE
  if (err.status === 422) {
    return 'Sutra Pro did not keep those tags. Use plain words: a tag that looks like a key, a token or a password, or that has a hidden character in it, is refused.'
  }
  if (err.status === 404) return 'Sutra Pro could not find that item any more.'
  if (err.status === 401) return 'Sutra Pro did not accept the change from this window. Reload the window and try again.'
  return 'That did not work. Try again.'
}

/** Why a summary did not load. A 404 means there is no such project (or projects are off): asking again will not help. */
export function summaryErrorWords(err: unknown): { message: string; retry: boolean } {
  if (err instanceof ApiError && err.status === 404) return { message: 'There is nothing to say about that project.', retry: false }
  if (err instanceof ApiError) return { message: 'That did not work. Try again.', retry: true }
  return { message: UNREACHABLE, retry: true }
}

/* ---------------- reads and the one write ---------------- */

/** The filters in use as query params, inside the router's bounds: `tag`, `q`, `state`, in that order. */
function filterParams(filter: WorkFilter): URLSearchParams {
  const p = new URLSearchParams()
  const tag = filter.tag.trim()
  const q = filter.q.trim()
  if (tag) p.set('tag', tag.slice(0, 40))
  if (q) p.set('q', q.slice(0, 200))
  if (filter.state) p.set('state', filter.state)
  return p
}

/** The query string for one window of GET /api/work: the filters, `limit`, then `offset` (left out at 0). */
export function workQuery(filter: WorkFilter, limit: number, offset = 0): string {
  const p = filterParams(filter)
  p.set('limit', String(Math.max(1, Math.min(WORK_LIMIT_MAX, Math.floor(limit)))))
  if (offset > 0) p.set('offset', String(Math.floor(offset)))
  return p.toString()
}

/** One numbered page of the list: page 1 is `?limit=50`, page 2 `?limit=50&offset=50`. One GET, never a loop. Reads need no token. */
export async function fetchWorkPage(filter: WorkFilter, page: number, size: number): Promise<WorkItem[]> {
  const rows = await api.get<unknown>(`/api/work?${workQuery(filter, size, (Math.max(1, Math.floor(page)) - 1) * size)}`)
  return mapWorkItems(rows)
}

/** The list in figures: how many rows these filters list over all pages (what the pager counts), and how many each state has. */
export async function fetchWorkTotals(filter: WorkFilter): Promise<WorkTotals> {
  const q = filterParams(filter).toString()
  const res = await api.get<unknown>(`/api/work/count${q ? `?${q}` : ''}`)
  const o = isObj(res) ? res : {}
  const states = isObj(o.states) ? o.states : {}
  return {
    total: count(o.total),
    states: { live: count(states.live), ask: count(states.ask), done: count(states.done), stopped: count(states.stopped) },
    usd: typeof o.usd === 'number' && Number.isFinite(o.usd) ? o.usd : 0,
    since: typeof o.since === 'string' && o.since ? o.since : null,
  }
}

/** Every tag in use and how many items carry it. */
export async function fetchWorkTags(): Promise<WorkTag[]> {
  return mapWorkTags(await api.get<unknown>('/api/work/tags'))
}

/** Replace an item's tags (the write: `api.put` attaches the X-Sutra-Token). Resolves to the set the server kept. */
export async function saveWorkTags(kind: WorkKind, id: string, typed: string[]): Promise<string[]> {
  const res = await api.put<unknown>(`/api/work/${kind}/${encodeURIComponent(id)}/tags`, { tags: typed })
  if (isObj(res) && Array.isArray(res.tags)) return res.tags.map(line).filter(Boolean)
  return checkTags(typed).tags
}

/** "How did it go?" for one project. */
export async function fetchWorkSummary(projectId: string): Promise<WorkSummary> {
  return mapWorkSummary(await api.get<unknown>(`/api/projects/${encodeURIComponent(projectId)}/summary`))
}
