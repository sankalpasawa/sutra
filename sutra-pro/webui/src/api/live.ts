import { api } from './client'
import type {
  AppInfo,
  AttentionItem,
  AttentionKind,
  GraphData,
  Project,
  ProjectStatus,
  ProviderStatus,
  Usage,
  VaultNote,
  VaultTreeDept,
} from './types'

/** `ProjectOut` from GET /api/projects (sutra_app/orchestrator/models.py). */
interface ProjectOut {
  id: string
  title?: string
  status: string
  paused?: boolean
  budget_usd?: number | null
  created_at?: string
}

/** The backend's 8 project statuses → the sidebar's 3 status dots. */
export function mapStatus(status: string, paused: boolean): ProjectStatus {
  if (paused || status === 'awaiting_approval') return 'attention'
  if (status === 'running' || status === 'planning' || status === 'reviewing') return 'running'
  return 'idle' // done, done_with_open_items, stopped, failed
}

/** GET /api/projects (read → no token needed). Newest first, per the backend. */
export async function fetchProjects(): Promise<Project[]> {
  const rows = await api.get<ProjectOut[]>('/api/projects')
  return rows.map((r) => ({
    id: r.id,
    name: r.title?.trim() || 'Untitled project',
    status: mapStatus(r.status, Boolean(r.paused)),
  }))
}

/** POST /api/projects (write → api.post attaches X-Sutra-Token). Returns the
 *  org-chat message id for the started project. */
export async function createProject(text: string): Promise<{ message_id?: string; duplicate?: boolean }> {
  const raw = crypto.randomUUID ? crypto.randomUUID() : `web-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  const client_id = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
  return api.post('/api/projects', { client_id, text })
}

// TODO(chunk-4 / sutra-vault-be): /api/vault/* is not merged yet, so these 404
// today and the data source falls back to mock. When the sutra-vault-be endpoints
// land (tree / doc / graph), these light up with no UI change — just flip LIVE.
export const fetchVaultTree = (): Promise<VaultTreeDept[]> => api.get('/api/vault/tree')
export const fetchVaultNote = (id: string): Promise<VaultNote> =>
  api.get(`/api/vault/doc?path=${encodeURIComponent(id)}`)
export const fetchVaultGlobalGraph = (): Promise<GraphData> => api.get('/api/vault/graph?scope=global')

/** `NeedsYouOut` from GET /api/needs-you (sutra_app/orchestrator/api/chat.py):
 *  open department questions + pending approvals. Fields are mapped defensively —
 *  the backend returns [] until a project runs, so the live path shows the empty
 *  state until then. TODO(wiring): tighten the field map + merge /api/heads-up
 *  once a populated NeedsYouOut exists to read. */
interface NeedsYouOut {
  id?: string
  kind?: string
  type?: string
  session?: string
  dept?: string
  project_id?: string
  project?: string
  dept_name?: string
  from?: string
  agent?: string
  worker?: string
  title?: string
  question?: string
  text?: string
  detail?: string
  waited?: string
  waited_human?: string
}

const ATTENTION_KINDS: AttentionKind[] = ['question', 'approval', 'decision', 'blocked']

/** GET /api/needs-you (read → no token). Maps the owner's open questions and
 *  pending approvals into the Attention inbox. */
export async function fetchAttention(): Promise<AttentionItem[]> {
  const rows = await api.get<NeedsYouOut[]>('/api/needs-you')
  return rows.map((r, i) => {
    const raw = String(r.kind ?? r.type ?? 'question')
    const kind: AttentionKind = (ATTENTION_KINDS as string[]).includes(raw) ? (raw as AttentionKind) : 'question'
    return {
      id: r.id ?? `needs-${i}`,
      kind,
      projectId: r.project_id ?? r.dept ?? r.session ?? '',
      projectName: r.project ?? r.dept_name ?? r.dept ?? 'A project',
      from: r.from ?? r.agent ?? 'Asha',
      worker: r.worker,
      title: r.title ?? r.question ?? r.text ?? 'Needs your input',
      detail: r.detail,
      waited: r.waited ?? r.waited_human,
    }
  })
}

/* ---------------- settings & logs ---------------- */

/** GET /api/connectors/status (read → no token). The providers' install, sign-in
 *  and today's usage. Returns real data whenever the backend serves the app. */
export async function fetchProviders(): Promise<ProviderStatus[]> {
  const res = await api.get<{ providers?: Array<Record<string, any>> }>('/api/connectors/status')
  return (res.providers ?? []).map((p) => ({
    name: String(p.name ?? 'provider'),
    installed: Boolean(p.installed),
    version: p.version ?? null,
    signedIn: Boolean(p.signed_in),
    method: p.method,
    detail: p.detail,
    health: { state: String(p.health?.state ?? 'unknown'), reason: p.health?.reason ?? null },
    today: { calls: Number(p.today?.calls ?? 0), tokens: Number(p.today?.tokens ?? 0), usd: Number(p.today?.usd ?? 0) },
  }))
}

/** GET /api/usage (read → no token). Totals + recent rows (snake_case → camel). */
export async function fetchUsage(): Promise<Usage> {
  const res = await api.get<{ rows?: Array<Record<string, any>>; totals?: Record<string, any> }>('/api/usage')
  const t = res.totals ?? {}
  return {
    totals: {
      calls: Number(t.calls ?? 0),
      usd: t.usd ?? null,
      tokensIn: t.tokens_in ?? null,
      tokensOut: t.tokens_out ?? null,
    },
    rows: (res.rows ?? []).slice(0, 50).map((r) => ({
      provider: r.provider,
      model: r.model,
      usd: r.usd ?? null,
      tokensIn: r.tokens_in ?? null,
      tokensOut: r.tokens_out ?? null,
      seconds: typeof r.seconds === 'number' ? r.seconds : undefined,
      how: r.how,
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
