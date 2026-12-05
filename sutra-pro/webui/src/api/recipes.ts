/** Recipes (Devin parity DV-3, switch SUTRA_RECIPES_V1): the ways of working the owner saves and
 *  starts again. The contract is the router sutra_app/orchestrator/api/recipes.py and the shapes
 *  RecipeService returns in sutra_app/orchestrator/recipes.py. Reads need no token; every write
 *  carries X-Sutra-Token. With the switch off none of these routes exists: a plain 404. */
import { api, ApiError } from './client'

/* ---------------- wire shapes (what the server sends) ---------------- */

export type RecipeKind = 'own' | 'starter'
export type RecipeStatus = 'active' | 'archived'

/** One thing a recipe asks for when it starts; `$1`..`$9` in its text stand for them, in order. */
export interface RecipeNeed {
  label: string
}

/** A recipe's six parts (recipes.py:3-10, clean_body at :61-88). */
export interface RecipeBody {
  overview: string
  procedure: string[]
  specifications: string[]
  advice: string[]
  forbidden: string[]
  needs: RecipeNeed[]
}

/** One row of GET /api/recipes: RecipeService.list (recipes.py:169-176), the owner's first
 *  (newest change first), then the starters (only when `archived` is off). */
export interface LiveRecipeRow {
  id: string
  title: string
  kind: RecipeKind
  status: RecipeStatus
  version: number
  overview: string
  updated_at: string | null
}

/** One entry of a recipe's history (recipes.py:194-195), newest first. */
export interface LiveRecipeVersion {
  version: number
  note: string
  created_at: string
  sha256: string
}

/** GET /api/recipes/{id}[?version=n]: RecipeService.get (recipes.py:184-197). A starter
 *  (RecipeService._starter, recipes.py:162-167) has no `current_version` and no versions. */
export interface LiveRecipe {
  id: string
  title: string
  kind: RecipeKind
  status: RecipeStatus
  version: number
  current_version?: number
  body: Partial<RecipeBody>
  versions: LiveRecipeVersion[]
  updated_at: string | null
}

/** POST /api/recipes (201), PUT /{id}, POST /{id}/revert, POST /{id}/copy (201): recipes.py:209, :233, :250, :264. */
export interface RecipeSaved {
  id: string
  version: number
}

/** POST /api/recipes/{id}/archive: recipes.py:259. */
export interface RecipeArchived {
  id: string
  status: RecipeStatus
}

/** POST /api/recipes/import: a DRAFT; nothing is saved (api/recipes.py:93-100). */
export interface RecipeImported {
  title: string
  body: RecipeBody
  draft: true
}

/** POST /api/recipes/{id}/start: 202 {message_id, turn, duplicate: false, client_id, recipe}
 *  (Accepted, models.py:587-589), or {duplicate: true, message_id, client_id} for a send that was
 *  stored before (api/recipes.py:141-154). */
export interface RecipeStartAnswer {
  duplicate: boolean
  message_id: number | null
  client_id: string
  turn?: 'started' | 'queued'
  recipe?: string
}

/** What a save sends: CreateIn / RecipeIn (api/recipes.py:32-40). */
export interface RecipePayload {
  title: string
  body: RecipeBody
  note: string
}

/* ---------------- UI shapes ---------------- */

export interface RecipeCard {
  id: string
  title: string
  kind: RecipeKind
  archived: boolean
  version: number
  overview: string
  updatedAt: string | null
}

export interface RecipeList {
  own: RecipeCard[]
  starters: RecipeCard[]
}

export interface RecipeVersionRow {
  version: number
  note: string
  createdAt: string | null
  inUse: boolean
}

export interface RecipeDetail {
  id: string
  title: string
  kind: RecipeKind
  archived: boolean
  /** The version whose words are shown (`?version=n`, else the one in use). */
  shownVersion: number
  /** The version in use: Start, Copy and Save as a file always use it. */
  currentVersion: number
  /** An earlier version is shown, not the one in use. */
  readingOld: boolean
  body: RecipeBody
  versions: RecipeVersionRow[]
  updatedAt: string | null
}

/** The editor's fields: each list part is one line per item. */
export interface RecipeForm {
  title: string
  overview: string
  procedure: string
  specifications: string
  advice: string
  forbidden: string
  needs: string
  note: string
}

/** The server's limits (recipes.py:36-42; ImportIn api/recipes.py:59; a note is kept to 120
 *  characters, recipes.py:208 and :230). Shown to the owner; the server checks them again. */
export const LIMITS = {
  title: 80,
  overview: 600,
  line: 300,
  procedure: 30,
  specifications: 20,
  advice: 20,
  forbidden: 20,
  needs: 9,
  needLabel: 80,
  note: 120,
  blank: 300,
  markdown: 30_000,
} as const

export type ListPart = 'procedure' | 'specifications' | 'advice' | 'forbidden'

/** The list parts in reading order, with the owner's words for each (as the old page said them). */
export const LIST_PARTS: ReadonlyArray<{ key: ListPart; label: string; ordered: boolean }> = [
  { key: 'procedure', label: 'Steps, in order', ordered: true },
  { key: 'specifications', label: 'The result must be like this', ordered: false },
  { key: 'advice', label: 'Good to know', ordered: false },
  { key: 'forbidden', label: 'Never do these', ordered: false },
]

/** A recipe id the server can answer: `rcp_` + 12 hex, or a starter's `starter-<slug>` (recipes.py:44-45). */
export const RECIPE_ID = /^(rcp_[0-9a-f]{12}|starter-[a-z0-9-]{1,60})$/

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const posInt = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : null)
const lines = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean)

/** One line per item: blank lines dropped (the server refuses an empty line). */
export const toLines = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
export const fromLines = (items: readonly string[]): string => items.join('\n')

/** A body with every part present, whatever the wire left out. Needs keep their places: `$n`
 *  counts them by position. */
export function normalizeBody(raw: unknown): RecipeBody {
  const b = isObj(raw) ? raw : {}
  return {
    overview: str(b.overview).trim(),
    procedure: lines(b.procedure),
    specifications: lines(b.specifications),
    advice: lines(b.advice),
    forbidden: lines(b.forbidden),
    needs: (Array.isArray(b.needs) ? b.needs : []).map((n) => ({ label: isObj(n) ? str(n.label).trim() : '' })),
  }
}

function toCard(r: Record<string, unknown>): RecipeCard {
  return {
    id: str(r.id),
    title: str(r.title).trim() || 'Untitled recipe',
    kind: r.kind === 'starter' ? 'starter' : 'own',
    archived: r.status === 'archived',
    version: posInt(r.version) ?? 1,
    overview: str(r.overview).trim(),
    updatedAt: typeof r.updated_at === 'string' && r.updated_at ? r.updated_at : null,
  }
}

/** GET /api/recipes → the owner's recipes and the starters, each in the server's order. A row
 *  whose id the server could never answer is left out. */
export function mapRecipeList(rows: unknown): RecipeList {
  const cards = (Array.isArray(rows) ? rows : []).filter(isObj).filter((r) => RECIPE_ID.test(str(r.id))).map(toCard)
  return { own: cards.filter((c) => c.kind === 'own'), starters: cards.filter((c) => c.kind === 'starter') }
}

/** GET /api/recipes/{id} → the reading view: the words of the shown version, the history newest
 *  first, and which version is in use. */
export function mapRecipe(raw: LiveRecipe): RecipeDetail {
  const kind: RecipeKind = raw.kind === 'starter' ? 'starter' : 'own'
  const shown = posInt(raw.version) ?? 1
  const current = posInt(raw.current_version) ?? shown
  const versions: RecipeVersionRow[] = (Array.isArray(raw.versions) ? raw.versions : [])
    .filter(isObj)
    .filter((v) => posInt(v.version) !== null)
    .map((v) => ({
      version: v.version as number,
      note: str(v.note).trim(),
      createdAt: str(v.created_at) || null,
      inUse: v.version === current,
    }))
    .sort((a, b) => b.version - a.version)
  return {
    id: str(raw.id),
    title: str(raw.title).trim() || 'Untitled recipe',
    kind,
    archived: raw.status === 'archived',
    shownVersion: shown,
    currentVersion: current,
    readingOld: kind === 'own' && shown !== current,
    body: normalizeBody(raw.body),
    versions,
    updatedAt: typeof raw.updated_at === 'string' && raw.updated_at ? raw.updated_at : null,
  }
}

export const EMPTY_FORM: RecipeForm = {
  title: '',
  overview: '',
  procedure: '',
  specifications: '',
  advice: '',
  forbidden: '',
  needs: '',
  note: '',
}

/** The editor's fields from a recipe's words (a change, a copy or an imported draft). */
export function formFromRecipe(title: string, body: RecipeBody): RecipeForm {
  return {
    title,
    overview: body.overview,
    procedure: fromLines(body.procedure),
    specifications: fromLines(body.specifications),
    advice: fromLines(body.advice),
    forbidden: fromLines(body.forbidden),
    needs: fromLines(body.needs.map((n) => n.label)),
    note: '',
  }
}

/** What Save sends: lines split, blank lines dropped, each "asks for" line a need. */
export function payloadFromForm(f: RecipeForm): RecipePayload {
  return {
    title: f.title.trim(),
    body: {
      overview: f.overview.trim(),
      procedure: toLines(f.procedure),
      specifications: toLines(f.specifications),
      advice: toLines(f.advice),
      forbidden: toLines(f.forbidden),
      needs: toLines(f.needs).map((label) => ({ label })),
    },
    note: f.note.trim(),
  }
}

export type BlankPart = { kind: 'text'; text: string } | { kind: 'blank'; n: number }

/** A line split at its blanks: `$1`..`$9` stand for what the recipe asks for, `$$` is one dollar
 *  sign (recipes.py:43). */
export function splitBlanks(text: string): BlankPart[] {
  const out: BlankPart[] = []
  const push = (t: string): void => {
    if (!t) return
    const last = out[out.length - 1]
    if (last && last.kind === 'text') last.text += t
    else out.push({ kind: 'text', text: t })
  }
  const re = /\$(\$|[1-9])/g
  let at = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    push(text.slice(at, m.index))
    if (m[1] === '$') push('$')
    else out.push({ kind: 'blank', n: Number(m[1]) })
    at = m.index + m[0].length
  }
  push(text.slice(at))
  return out
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "28 Nov 2026" in the viewer's time zone; '' for no date. */
export function shortDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** "28 Nov 2026, 09:12" in the viewer's time zone; '' for no date. */
export function dateTime(iso: string | null): string {
  const day = shortDate(iso)
  if (!day || !iso) return day
  const d = new Date(iso)
  return `${day}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** One id per Start form, so a second press of the same form starts nothing twice (the server
 *  answers `duplicate`). StartIn.client_id is ^[A-Za-z0-9_-]{8,64}$ (api/recipes.py:65). */
export function newClientId(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  const bytes = new Uint8Array(12)
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  return `r${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/** The recipe as a Markdown file (GET, no token; Content-Disposition: attachment). */
export const exportUrl = (id: string): string => `/api/recipes/${encodeURIComponent(id)}/export`

const NO_TOKEN = 'This window was opened without its access token. Reload it from the app.'
export const UNREACHABLE = 'Sutra Pro could not be reached. Check that it is still open.'

/** The sentence to show for a refused call. The server's own words come from its error envelope
 *  {error: {code, message, details}} (orchestrator/api/deps.py:77-102, errors.py:96-97); a
 *  request the framework refused adds its first violation. */
export function refusalWords(status: number, data: unknown): string {
  const err = isObj(data) && isObj(data.error) ? data.error : null
  if (err && typeof err.code === 'string' && err.code) {
    if (status === 401 && err.code === 'bad_token') return NO_TOKEN
    const message = str(err.message).trim()
    const violations = isObj(err.details) && Array.isArray(err.details.violations) ? err.details.violations : []
    const first = violations.find(isObj)
    const why = first ? str(first.message).trim() : ''
    if (message && why && message === 'The request was refused') return `${message}: ${why}`
    if (message) return message
  }
  return `Sutra Pro answered ${status}. Try again.`
}

/* ---------------- reads (no token needed; api.get attaches it anyway) ---------------- */

/** GET /api/recipes[?archived=1] (api/recipes.py:87-90). */
export async function fetchRecipes(archived: boolean): Promise<RecipeList> {
  return mapRecipeList(await api.get<unknown>(archived ? '/api/recipes?archived=1' : '/api/recipes'))
}

/** GET /api/recipes/{id}[?version=n] (api/recipes.py:107-110). */
export async function fetchRecipe(id: string, version?: number | null): Promise<RecipeDetail> {
  if (!RECIPE_ID.test(id)) throw new ApiError(404, 'that recipe was not found')
  const q = version ? `?version=${version}` : ''
  return mapRecipe(await api.get<LiveRecipe>(`/api/recipes/${encodeURIComponent(id)}${q}`))
}

/* ---------------- writes (token) ---------------- */

/** A write with the launch token. It goes through fetch here rather than api.post/put because a
 *  refusal must keep the server's own sentence ("A recipe needs at least one step in its
 *  procedure"), which client.ts's ApiError does not carry. */
async function send<T>(method: 'POST' | 'PUT', path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: { 'X-Sutra-Token': api.token, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, UNREACHABLE)
  }
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  if (!res.ok) throw new ApiError(res.status, refusalWords(res.status, data))
  return data as T
}

const at = (id: string): string => `/api/recipes/${encodeURIComponent(id)}`

/** POST /api/recipes {title, body, note} → 201 {id, version: 1} (api/recipes.py:102-105). */
export const createRecipe = (p: RecipePayload): Promise<RecipeSaved> => send('POST', '/api/recipes', p)

/** PUT /api/recipes/{id} {title, body, note} → a new version (api/recipes.py:112-115). */
export const updateRecipe = (id: string, p: RecipePayload): Promise<RecipeSaved> => send('PUT', at(id), p)

/** POST /api/recipes/{id}/revert {version} → a NEW version with that version's words (api/recipes.py:117-120). */
export const revertRecipe = (id: string, version: number): Promise<RecipeSaved> =>
  send('POST', `${at(id)}/revert`, { version })

/** POST /api/recipes/{id}/archive {archived} → {id, status} (api/recipes.py:122-125). */
export const archiveRecipe = (id: string, archived: boolean): Promise<RecipeArchived> =>
  send('POST', `${at(id)}/archive`, { archived })

/** POST /api/recipes/{id}/copy {} → 201 {id, version}: the owner's own copy (api/recipes.py:127-130). */
export const copyRecipe = (id: string): Promise<RecipeSaved> => send('POST', `${at(id)}/copy`, {})

/** POST /api/recipes/import {markdown} → a draft; nothing is saved (api/recipes.py:93-100). */
export const importRecipe = (markdown: string): Promise<RecipeImported> =>
  send('POST', '/api/recipes/import', { markdown })

/** POST /api/recipes/{id}/start {blanks, client_id} (api/recipes.py:141-154). The recipe becomes a
 *  request in the org chat, planned and asked like any request: this spends model quota, so only
 *  the owner's own press of Start calls it. */
export const startRecipe = (id: string, blanks: string[], clientId: string): Promise<RecipeStartAnswer> =>
  send('POST', `${at(id)}/start`, { blanks, client_id: clientId })

/** A project id the server can answer for save-as-recipe. Node/project ids are opaque; we only
 *  guard that one is non-empty and path-safe before building the URL. */
export const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,120}$/

/** POST /api/projects/{id}/save-as-recipe {} → {title, body, draft: true} (api/recipes.py:156-159).
 *  A DRAFT made by code from a finished project: its title, and the titles of its steps as the
 *  procedure. Nothing is saved — the owner opens it in the editor and saves it (this is the
 *  "Start from this" / "Save as a recipe" wiring; it needs SUTRA_NODES_V1 and SUTRA_RECIPES_V1). */
export const saveAsRecipe = (projectId: string): Promise<RecipeImported> =>
  send('POST', `/api/projects/${encodeURIComponent(projectId)}/save-as-recipe`, {})
