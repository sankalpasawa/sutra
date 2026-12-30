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

/** D880: what one run sent to the shared library when it ended, or what you passed on by hand (shared_auto.py `sent`). */
export interface SentRun {
  run: string
  at: string | null
  ok: boolean
  pr: string | null
  branch: string | null
  note: string
  refusal: string
  sent: Array<{ name: string; version: number | null }>
  skipped: number
  byHand: boolean
}

export interface SharedStatus {
  /** D880: is sending a run's templates when it ends on, and the last records of what went there (oldest first). */
  afterRun: boolean
  sent: SentRun[]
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
  /** Every file that goes, with its text; the text is null while the check has a finding. */
  files: Array<{ path: string; bytes: number | null; text: string | null }>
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

/** A link is only followed when it is a plain github.com address. */
export const safeGithub = (url: string | null): string => (url && /^https:\/\/github\.com\/[A-Za-z0-9_./-]+$/.test(url) ? url : '')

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
  const sent = (Array.isArray(s.sent) ? s.sent : []).filter(isObj).map((r) => ({
    run: str(r.run),
    at: typeof r.at === 'string' && r.at ? r.at : null,
    ok: r.ok === true,
    pr: typeof r.pr === 'string' && r.pr ? r.pr : null,
    branch: typeof r.branch === 'string' && r.branch ? r.branch : null,
    note: str(r.note),
    refusal: str(r.refusal),
    sent: (Array.isArray(r.sent) ? r.sent : []).filter(isObj).map((i) => ({ name: str(i.name), version: int(i.version) })),
    skipped: Array.isArray(r.skipped) ? r.skipped.length : 0,
    byHand: r.by_hand === true,
  }))
  return {
    afterRun: s.after_run === true,
    sent,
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
    .map((f) => ({ path: str(f.path), bytes: int(f.bytes), text: typeof f.text === 'string' ? f.text : null }))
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

/** D883: how old the last sync may be before opening the page syncs again. */
export const SYNC_AFTER_MS = 10 * 60_000

/** D883: is the record worth a sync now: a library is set, and the last sync failed, never ran, or is older than SYNC_AFTER_MS. */
export function syncDue(s: SharedStatus, now: number): boolean {
  if (!s.connected) return false
  const at = s.lastSynced ? Date.parse(s.lastSynced) : NaN
  return s.error !== '' || Number.isNaN(at) || now - at > SYNC_AFTER_MS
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
