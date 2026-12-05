/** Work: everything Sutra Pro did, in one list (Devin parity DV-2, the SUTRA_WORK_V1 switch).
 *
 *  The contract (sutra_app/orchestrator/api/work.py, sutra_app/orchestrator/work.py):
 *    GET /api/work?tag=&q=&status=&limit=&offset=  -> WorkItemOut[]   newest first; limit 1..200 (api/work.py:47-48)
 *    GET /api/work/count?tag=&q=&status=           -> {total}         rows over all pages for the same filters (api/work.py:50-54)
 *    GET /api/work/tags                            -> WorkTagOut[]    most used first (work.py:133-135)
 *    PUT /api/work/{kind}/{id}/tags  {tags}        -> {tags}          the whole set is replaced; needs the token (api/work.py:57-60)
 *    GET /api/projects/{id}/summary                -> WorkSummaryOut  "How did it go?"; needs SUTRA_NODES_V1 too (api/work.py:62-65)
 *  The routes exist only while SUTRA_WORK_V1 is on. With it off every path is a 404 (main.py:236, api/work.py:28-30).
 *
 *  The mappers are pure and defensive: they keep what the server sent and invent nothing. */
import { isTeamId, projectRoute, teamRoute } from '../lib/routes'
import { api, ApiError } from './client'

/* ---------------- the wire: exact shapes ---------------- */

/** One row of GET /api/work: WorkService.items (sutra_app/orchestrator/work.py:130-131). `link` points at the old
 *  server pages (`/d/<team>/`, `/p/<id>`, work.py:106,121) and is never read: the React app routes by kind and id
 *  (`dept` of a task, `id` of a project) through lib/routes.ts. */
export interface WorkItemOut {
  kind: 'task' | 'project'
  id: string
  title: string
  status: string
  status_word: string
  team: string
  /** A task's team id (its department, `web-design`), beside `team` (its name). Only a task's row has it (work.py:128). */
  dept?: string
  created_at: string
  ended_at: string | null
  tags: string[]
  link: string
}

/** One row of GET /api/work/tags (work.py:135). */
export interface WorkTagOut {
  tag: string
  count: number
}

/** One step of a summary (work.py:188-189). */
export interface WorkStepOut {
  name: string
  role: string
  state: string
  state_word: string
  tries: number
  calls: number
  usd: number | null
  why: string
}

/** GET /api/projects/{id}/summary: WorkService.summary (work.py:217-219). */
export interface WorkSummaryOut {
  project_id: string
  title: string
  status: string
  status_word: string
  calls: number
  usd: number | null
  minutes: number | null
  steps: WorkStepOut[]
  questions: number
  answered_by_sutra: number
  scope_notices: number
  retries: number
  stop_reason: string
  lines: string[]
}

/* ---------------- what the screen draws ---------------- */

export type WorkKind = 'task' | 'project'
export type WorkTone = 'working' | 'waiting' | 'done' | 'partial' | 'failed' | 'idle'

export interface WorkItem {
  /** `kind:id`: unique across tasks and projects. */
  key: string
  kind: WorkKind
  kindLabel: 'Task' | 'Project'
  id: string
  title: string
  /** The raw status (what the status filter sends back). */
  status: string
  /** The server's owner words for the status. */
  statusWord: string
  tone: WorkTone
  /** A task's team (its org unit name, else its team id). A project has none. */
  team: string
  /** A task's team id; '' for a project or a row the server sent without a valid one. */
  dept: string
  createdAt: string
  endedAt: string | null
  tags: string[]
  /** The React route that opens it: a task opens its team's page (`/team/:deptId`), a project its plan page; null when the
   *  task names no valid team. */
  route: string | null
  /** The status is an end state: it finished, stopped, failed or was cancelled. */
  ended: boolean
}

export interface WorkTag {
  tag: string
  count: number
}

export interface WorkFilter {
  q: string
  tag: string
  status: string
}

export interface WorkSummaryStep {
  name: string
  stateWord: string
  /** "5 credits", "about $1.10", "2 tries": only the facts the server reported. */
  facts: string[]
}

export interface WorkSummary {
  projectId: string
  title: string
  statusWord: string
  /** The server's plain sentences, in its order (work.py:193-216). */
  lines: string[]
  steps: WorkSummaryStep[]
}

/* ---------------- the server's rules, mirrored ---------------- */

/** The router's page cap (api/work.py:48, `le=200`). */
export const WORK_LIMIT_MAX = 200
/** A tag is 1..30 characters and an item has at most 8 (work.py:29-30). */
export const TAG_MAX = 30
export const TAGS_PER_ITEM = 8

/** The server's owner words for every status (work.py:32-36): a fallback when a row has no `status_word`, and the
 *  labels of the status filter. */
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

/** The status filter's order: live work first, then the ends (sutra_app/ui/static/js/work_view.js:15). */
export const STATUS_ORDER: readonly string[] = [
  'running',
  'starting',
  'queued',
  'blocked',
  'waiting_user',
  'awaiting_approval',
  'planning',
  'reviewing',
  'done',
  'done_with_open_items',
  'stopped',
  'crashed',
  'failed',
  'cancelled',
]

/** Two statuses share the words "Waiting for your answer": one is a task's, the other a project's. */
const STATUS_KIND: Readonly<Record<string, string>> = { waiting_user: 'tasks', awaiting_approval: 'projects' }

const TONE: Readonly<Record<string, WorkTone>> = {
  running: 'working',
  starting: 'working',
  planning: 'working',
  reviewing: 'working',
  queued: 'idle',
  blocked: 'idle',
  waiting_user: 'waiting',
  awaiting_approval: 'waiting',
  done: 'done',
  done_with_open_items: 'partial',
  stopped: 'idle',
  cancelled: 'idle',
  crashed: 'failed',
  failed: 'failed',
}

/** The end states of a task (schema.py:62-63) and of a project (schema.py:261). */
const ENDED = new Set(['done', 'done_with_open_items', 'stopped', 'crashed', 'cancelled', 'failed'])

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** A wire value as one clean line: control characters and runs of spaces collapsed (work_view.js:13). */
function line(v: unknown): string {
  const s = typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0
}

/** The server's sentences name the app "Sutra" in three fixed phrases (work.py:196,202,207,211). The product is
 *  Sutra Pro, so those phrases, and only those, say so. A title or a reason inside a sentence is left as it is. */
export function productName(sentence: string): string {
  return sentence.replace(/\bSutra (?=was closed|answered|could not check)/g, 'Sutra Pro ')
}

/** Statuses in the filter's order; one the order does not know goes last. */
export function orderStatuses(statuses: Iterable<string>): string[] {
  const rank = (s: string): number => {
    const i = STATUS_ORDER.indexOf(s)
    return i < 0 ? STATUS_ORDER.length : i
  }
  return [...new Set([...statuses].filter(Boolean))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

/** The status filter's choices: EVERY status the server can return (`STATUS_ORDER`, the server's own list of words), not only the ones on
 *  the pages loaded so far: the server has no route that lists the statuses in use, and a status that is only on page 4 must be
 *  selectable from page 1. The server's words, told apart where two share them. A chosen status the list does not know is kept. */
export function statusOptions(selected = ''): { value: string; label: string }[] {
  const values = orderStatuses(selected ? [...STATUS_ORDER, selected] : STATUS_ORDER)
  const labels = values.map((s) => STATUS_WORDS[s] ?? s)
  return values.map((value, i) => {
    const twin = labels.filter((l) => l === labels[i]).length > 1
    return { value, label: twin ? `${labels[i]} (${STATUS_KIND[value] ?? value})` : labels[i] }
  })
}

/** "today, 2:05 PM", "4 Dec" or "4 Dec 2025" for a row's start; '' when the time cannot be read. */
export function whenLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return ''
  if (d.toDateString() === now.toDateString()) {
    return `today, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  }
  return d.toLocaleDateString(
    undefined,
    d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' },
  )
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
    kindLabel: kind === 'project' ? 'Project' : 'Task',
    id,
    title: line(row.title) || 'Untitled',
    status,
    statusWord: line(row.status_word) || STATUS_WORDS[status] || status,
    tone: TONE[status] ?? 'idle',
    team: kind === 'task' ? line(row.team) : '',
    dept,
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
    endedAt: typeof row.ended_at === 'string' && row.ended_at ? row.ended_at : null,
    tags: Array.isArray(row.tags) ? row.tags.map(line).filter(Boolean) : [],
    route: kind === 'project' ? projectRoute(id) : dept ? teamRoute(dept) : null,
    ended: ENDED.has(status),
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
    return { name: line(st.name) || 'A step', stateWord: line(st.state_word), facts }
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

/** A tag as the server keeps it: spaces collapsed, lower case (work.py:49,53). */
export function normalizeTag(typed: string): string {
  return collapse(typed).toLowerCase()
}

/** The server's format rule for one kept tag (work.py:54-55), or null when it passes. The server also refuses a tag
 *  that looks like a key, a token or a password, or that holds a hidden character; only it can say that. */
export function tagProblem(tag: string): string | null {
  const n = [...tag].length
  if (n < 1 || n > TAG_MAX || !TAG_FIRST.test(tag) || !TAG_CHARS.test(tag)) {
    return `A tag is 1 to ${TAG_MAX} letters, digits, spaces, dashes or underscores.`
  }
  return null
}

/** Check a set of typed tags as the server will (work.py:39-60). `typed` is what to send, as the owner typed it: the
 *  server looks for the shape of a key before it lower-cases (work.py:40-42), so it must see the typed text. `tags` is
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

/** The filters in use as query params, inside the router's bounds (api/work.py:47-48): `tag`, `q`, `status`, in that order. */
function filterParams(filter: WorkFilter): URLSearchParams {
  const p = new URLSearchParams()
  const tag = filter.tag.trim()
  const q = filter.q.trim()
  const status = filter.status.trim()
  if (tag) p.set('tag', tag.slice(0, 40))
  if (q) p.set('q', q.slice(0, 200))
  if (status) p.set('status', status.slice(0, 30))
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

/** How many items the list holds for these filters over all its pages (what the pager counts). One GET: the same
 *  filters as the page, no limit and no offset. */
export async function fetchWorkCount(filter: WorkFilter): Promise<number> {
  const q = filterParams(filter).toString()
  const res = await api.get<unknown>(`/api/work/count${q ? `?${q}` : ''}`)
  return isObj(res) ? count(res.total) : 0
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
