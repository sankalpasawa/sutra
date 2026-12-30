import { api } from './client'
import type {
  AppInfo,
  Project,
  ProjectStatus,
  Usage,
} from './types'

/** `ProjectOut` from GET /api/projects (sutra_app/orchestrator/models.py). */
interface ProjectOut {
  id: string
  title?: string
  status: string
  paused?: boolean
  budget_usd?: number | null
  created_at?: string
  /** Its limits, and the plan once there is one: a step names the team that does it. */
  caps?: { plan?: ReadonlyArray<{ dept?: string | null }> | null } | null
}

/** The backend's 8 project statuses → the sidebar's 3 status dots. */
export function mapStatus(status: string, paused: boolean): ProjectStatus {
  if (paused || status === 'awaiting_approval') return 'attention'
  if (status === 'running' || status === 'planning' || status === 'reviewing') return 'running'
  return 'idle' // done, done_with_open_items, stopped, failed
}

/** The size of the page `GET /api/projects` answers when no `limit` is sent (api/projects.py `limit: int = 50`). A full first page means there may be more. */
const PROJECTS_FIRST_PAGE = 50
/** The page size asked for after the first (the store clamps `limit` to 200, projects.py `list_projects`). */
const PROJECTS_NEXT_PAGE = 200
/** A guard against a server that never answers a short page: at most this many reads (4,050 plans). */
const PROJECTS_MAX_READS = 21

/** GET /api/projects (read → no token needed), EVERY page. Newest first, per the backend. The first read is the route's own page of 50;
 *  a full page means there may be more, so the next reads ask `?limit=200&offset=<rows so far>` until a page comes back short. The list is
 *  never cut at 50: the sidebar's count and its "more in Work" are for all of them. A row seen twice (a plan started between two reads
 *  moves every offset) is kept once. */
export async function fetchProjects(): Promise<Project[]> {
  const all: ProjectOut[] = []
  const seen = new Set<string>()
  let want = PROJECTS_FIRST_PAGE
  let read = 0
  for (let reads = 0; reads < PROJECTS_MAX_READS; reads += 1) {
    const rows = await api.get<ProjectOut[]>(reads === 0 ? '/api/projects' : `/api/projects?limit=${PROJECTS_NEXT_PAGE}&offset=${read}`)
    read += rows.length
    for (const r of rows) {
      if (!seen.has(r.id)) {
        seen.add(r.id)
        all.push(r)
      }
    }
    if (rows.length < want) break
    want = PROJECTS_NEXT_PAGE
  }
  return all.map((r) => ({
    id: r.id,
    name: r.title?.trim() || 'Untitled project',
    status: mapStatus(r.status, Boolean(r.paused)),
    state: r.status,
    teams: new Set((r.caps?.plan ?? []).flatMap((step) => step.dept || [])).size,
  }))
}

/* ---------------- settings & logs ---------------- */

/** How many calls the usage list shows: the newest this many (the totals still count every call). */
const USAGE_LIST_LIMIT = 50
/** The one URL of the usage read. `newest=true` makes the rows the LAST `limit` calls: without it the route returns the first 50
 *  ever made, so the list stopped moving at the 50th call while the totals kept growing (orchestrator/api/usage.py). */
const USAGE_PATH = `/api/usage?include_stub=0&newest=true&limit=${USAGE_LIST_LIMIT}`

/** GET /api/usage?include_stub=0&newest=true&limit=50 (read → no token). Totals + rows (snake_case → camel). The rows are the newest
 *  calls, newest first (the route sends them oldest first). The offline demo's own rows (provider `stub`) are left out of both, as in
 *  Logs (orchestrator/api/usage.py: `include_stub`, false by default). */
export async function fetchUsage(): Promise<Usage> {
  const res = await api.get<{ rows?: Array<Record<string, any>>; totals?: Record<string, any> }>(USAGE_PATH)
  const t = res.totals ?? {}
  return {
    totals: {
      calls: Number(t.calls ?? 0),
      usd: t.usd ?? null,
      tokensIn: t.tokens_in ?? null,
      tokensOut: t.tokens_out ?? null,
    },
    rows: (res.rows ?? [])
      .slice(-USAGE_LIST_LIMIT)
      .reverse()
      .map((r) => ({
        provider: r.provider,
        model: r.model,
        usd: r.usd ?? null,
        tokensIn: r.tokens_in ?? null,
        tokensOut: r.tokens_out ?? null,
        seconds: typeof r.seconds === 'number' ? r.seconds : undefined,
        how: r.how,
        at: r.at,
        dept: r.dept_id ?? null,
        purpose: r.purpose,
        ok: r.ok,
      })),
  }
}

/** GET /api/health + GET /api/config → the app's version, schema and where it
 *  keeps data. Two reads merged. */
export async function fetchAppInfo(): Promise<AppInfo> {
  const [health, config] = await Promise.all([
    api.get<Record<string, any>>('/api/health'),
    api.get<Record<string, any>>('/api/config'),
  ])
  return {
    version: String(health.version ?? config.version ?? '—'),
    schema: Number(health.schema ?? 0),
    dataDir: String(config.data_dir ?? ''),
    connector: String(config.connector ?? 'auto'),
    engine: String(config.engine ?? 'process'),
    offline: Boolean(config.offline),
  }
}
