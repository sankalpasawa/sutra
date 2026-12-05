/** The central (Shared) library (D501). The contract is the engine router
 *  sutra_app/engine/api/shared_library.py:74-77 and the shapes sutra_app/engine/shared_library.py
 *  (`status`, :/def status) and sutra_app/engine/shared_share.py (`what`/`send`, :319/:338).
 *
 *    GET  /api/shared-library?dept=          this computer's own record — never the network
 *    POST /api/shared-library/sync?dept=     pull, check, take what passes; the new status (token)
 *    POST /api/shared-library/share/check    {kind, ...} what a share would send + the cleaning findings (token)
 *    POST /api/shared-library/share          {kind, ..., digest} branch + pull request on the shared repo (token)
 *
 *  Every engine route carries `?dept=` (the team that asks; the library is one for the whole app,
 *  D26, so the answer is the same for every team). Writes carry X-Sutra-Token. With no shared
 *  library set, `connected` is false and the UI shows nothing. */
import { api } from './client'

/* ---------------- wire shapes (what the server sends) ---------------- */

/** One row of the status' `items` (shared_library.py STATUS_SCHEMA). */
export interface LiveSharedItem {
  kind: string
  key: string
  name: string
  version?: number
  author?: string | null
  state: 'taken' | 'shared' | 'refused'
  why?: string
  local?: unknown
}

/** GET /api/shared-library (shared_library.py `status`). */
export interface LiveSharedStatus {
  schema: string
  connected: boolean
  repo: string
  last_synced: string | null
  last_ok: string | null
  commit: string | null
  error: string
  items: LiveSharedItem[]
  counts: { taken?: number; shared?: number; refused?: number }
}

/** One cleaning-check finding (shared_clean findings; the old page read `file`, `line`, `words`). */
export interface LiveShareFinding {
  file?: string
  line?: number
  words: string
}

/** POST /api/shared-library/share/check (shared_share.what → _public). A refused share is 200
 *  with `ok` false and `refusal` in plain words. */
export interface LiveShareCheck {
  ok?: boolean
  kind?: string
  key?: string
  name?: string
  version?: number
  digest?: string
  already?: number | null
  left_out?: string[]
  files?: Array<{ path: string; bytes?: number }>
  findings?: LiveShareFinding[]
  refusal?: string
  branch?: string | null
}

/** POST /api/shared-library/share (shared_share.send → adds branch/pr/note). */
export interface LiveShareSent extends LiveShareCheck {
  branch?: string | null
  pr?: string | null
  note?: string
}

/** What names one library item for a share (shared_library.py REF_KEYS). */
export type ShareRef =
  | { kind: 'template'; artifact: string; section: string; slug: string; version: number }
  | { kind: 'run-template'; id: string }
  | { kind: 'program'; run: string; type: string }

/* ---------------- UI shapes ---------------- */

export interface SharedItem {
  kind: string
  key: string
  name: string
  version: number | null
  author: string | null
  state: 'taken' | 'shared' | 'refused'
  why: string
}

export interface SharedStatus {
  connected: boolean
  repo: string
  lastSynced: string | null
  lastOk: string | null
  commit: string | null
  error: string
  counts: { taken: number; shared: number; refused: number }
  items: SharedItem[]
}

export interface ShareFinding {
  file: string
  line: number | null
  words: string
}

export interface ShareSeen {
  ok: boolean
  kind: string
  name: string
  version: number | null
  digest: string
  already: number | null
  files: Array<{ path: string; bytes: number | null }>
  leftOut: string[]
  findings: ShareFinding[]
  refusal: string
}

export interface ShareResult {
  ok: boolean
  branch: string | null
  pr: string | null
  note: string
  refusal: string
}

/* ---------------- pure helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null)
const posCount = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0)

const STATE = new Set(['taken', 'shared', 'refused'])

/** The kinds the central library shares, with the owner's words (shared_library.js KINDS). */
export const SHARE_KIND_WORDS: Record<string, string> = {
  template: 'section template',
  'run-template': 'run template',
  program: 'program',
}

export function mapStatus(raw: unknown): SharedStatus {
  const s = isObj(raw) ? raw : {}
  const counts = isObj(s.counts) ? s.counts : {}
  const items = (Array.isArray(s.items) ? s.items : [])
    .filter(isObj)
    .filter((r) => STATE.has(str(r.state)))
    .map((r) => ({
      kind: str(r.kind),
      key: str(r.key),
      name: str(r.name) || str(r.key),
      version: int(r.version),
      author: typeof r.author === 'string' && r.author ? r.author : null,
      state: str(r.state) as SharedItem['state'],
      why: str(r.why),
    }))
  return {
    connected: s.connected === true,
    repo: str(s.repo),
    lastSynced: typeof s.last_synced === 'string' && s.last_synced ? s.last_synced : null,
    lastOk: typeof s.last_ok === 'string' && s.last_ok ? s.last_ok : null,
    commit: typeof s.commit === 'string' && s.commit ? s.commit : null,
    error: str(s.error),
    counts: { taken: posCount(counts.taken), shared: posCount(counts.shared), refused: posCount(counts.refused) },
    items,
  }
}

export function mapShareCheck(raw: unknown): ShareSeen {
  const s = isObj(raw) ? raw : {}
  const files = (Array.isArray(s.files) ? s.files : [])
    .filter(isObj)
    .filter((f) => typeof f.path === 'string')
    .map((f) => ({ path: str(f.path), bytes: int(f.bytes) }))
  const leftOut = (Array.isArray(s.left_out) ? s.left_out : []).filter((x): x is string => typeof x === 'string')
  const findings = (Array.isArray(s.findings) ? s.findings : [])
    .filter(isObj)
    .filter((f) => typeof f.words === 'string')
    .map((f) => ({ file: str(f.file), line: int(f.line), words: str(f.words) }))
  return {
    ok: s.ok === true,
    kind: str(s.kind),
    name: str(s.name),
    version: int(s.version),
    digest: str(s.digest),
    already: int(s.already),
    files,
    leftOut,
    findings,
    refusal: str(s.refusal),
  }
}

export function mapShareSent(raw: unknown): ShareResult & { seen: ShareSeen } {
  const s = isObj(raw) ? raw : {}
  return {
    ok: s.ok === true,
    branch: typeof s.branch === 'string' && s.branch ? s.branch : null,
    pr: typeof s.pr === 'string' && s.pr ? s.pr : null,
    note: str(s.note),
    refusal: str(s.refusal),
    seen: mapShareCheck(raw),
  }
}

/** "3 Dec 2026, 11:20" for the app's own time stamp; '' for anything else. The stamp is written by
 *  the app on this computer, so — like the old page (shared_library.js `when`) — its parts are read
 *  straight from the string, never shifted to another time zone. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function when(iso: string | null): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(typeof iso === 'string' ? iso : '')
  if (!m) return ''
  const month = Number(m[2])
  if (month < 1 || month > 12) return ''
  return `${Number(m[3])} ${MONTHS[month - 1]} ${m[1]}, ${m[4]}:${m[5]}`
}

/** The status' one-line summary, as the old page said it (shared_library.js lineHtml). */
export function statusLine(s: SharedStatus): string {
  if (s.error) {
    const at = when(s.lastOk)
    return at ? `${s.error} Last synced ${at}.` : s.error
  }
  const at = when(s.lastOk)
  if (!at) return 'not synced yet.'
  const parts = [
    [s.counts.taken, 'taken'],
    [s.counts.shared, 'to view'],
    [s.counts.refused, 'not taken'],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, w]) => `${n} ${w}`)
  return `synced ${at}.${parts.length ? ` ${parts.join(', ')}.` : ''}`
}

const deptQ = (dept: string): string => (dept ? `?dept=${encodeURIComponent(dept)}` : '')

/* ---------------- calls ---------------- */

/** GET /api/shared-library (read; no token needed, api.get attaches it anyway). */
export async function fetchSharedStatus(dept: string): Promise<SharedStatus> {
  return mapStatus(await api.get<unknown>(`/api/shared-library${deptQ(dept)}`))
}

/** POST /api/shared-library/sync (token): pull, check, take; the new status. */
export async function syncSharedLibrary(dept: string): Promise<SharedStatus> {
  return mapStatus(await api.post<unknown>(`/api/shared-library/sync${deptQ(dept)}`, {}))
}

/** POST /api/shared-library/share/check (token): what a share would send + findings. Nothing leaves this computer. */
export async function checkShare(dept: string, ref: ShareRef): Promise<ShareSeen> {
  return mapShareCheck(await api.post<unknown>(`/api/shared-library/share/check${deptQ(dept)}`, ref))
}

/** POST /api/shared-library/share (token): branch + pull request with the owner's own GitHub login.
 *  `digest` is the one `check` answered, so what is sent is what was seen. */
export async function sendShare(dept: string, ref: ShareRef, digest: string): Promise<ShareResult & { seen: ShareSeen }> {
  return mapShareSent(await api.post<unknown>(`/api/shared-library/share${deptQ(dept)}`, { ...ref, digest }))
}
