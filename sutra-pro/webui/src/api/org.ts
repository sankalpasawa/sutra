/** What the Agent Org knows beside the list of teams (api/orgTeams.ts): how often each team ran and how much of its newest run is built
 *  (GET /api/chart/standing), the chart with its parts (GET /api/chart), what changed in it (GET /api/chart/changes), what it notes about itself
 *  (GET /api/chart/notes) and what each team cost (GET /api/ops/usage). Everything here is a read, except a new purpose and the answer to a change. */
import { ApiError, api } from './client'

const text = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
const rows = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => x !== null && typeof x === 'object') : [])

/* ---------------- what the server says ---------------- */

/** The runs of one team; `done` and `total` count the workflows of its newest one. `project` is the plan that it shares with other teams. */
export interface Standing {
  runs: number
  firstAt: string
  lastAt: string
  done: number
  total: number
  project: { id: string; name: string } | null
}
export async function fetchStanding(): Promise<ReadonlyMap<string, Standing>> {
  const out = rows(await api.get<unknown>('/api/chart/standing')).map((r): [string, Standing] => {
    const id = text(r.project_id)
    return [text(r.id), { runs: count(r.runs), firstAt: text(r.first_at), lastAt: text(r.last_at), done: count(r.done), total: count(r.total), project: id ? { id, name: text(r.project_title) || id } : null }]
  })
  return new Map(out)
}

export interface Chart {
  version: number
  /** The parts of a team, by the team that they belong to. */
  parts: ReadonlyMap<string, string[]>
}
export async function fetchChart(): Promise<Chart> {
  const raw = await api.get<{ version?: unknown; nodes?: unknown }>('/api/chart'), parts = new Map<string, string[]>()
  const nodes = rows(raw?.nodes), above = new Map(nodes.map((n) => [text(n.id), text(n.parent_id)])), kinds = new Map(nodes.map((n) => [text(n.id), text(n.kind)]))
  for (const n of nodes) {
    if (text(n.kind) !== 'division') continue
    let team = text(n.parent_id)
    while (kinds.get(team) === 'division') team = above.get(team) ?? ''
    parts.set(team, [...(parts.get(team) ?? []), text(n.name) || text(n.id)])
  }
  return { version: count(raw?.version), parts }
}

/** What each team cost, in dollars: this month, or from the beginning. The same answer as the usage page of Settings, so that both say one sum. */
export async function fetchTeamCosts(period: 'month' | 'all'): Promise<ReadonlyMap<string, number>> {
  const raw = await api.get<{ teams?: unknown }>(`/api/ops/usage?period=${period}&include_stub=0`)
  return new Map(rows(raw?.teams).map((t): [string, number] => [text(t.key), typeof t.usd === 'number' ? t.usd : 0]))
}

export type ChangeStatus = 'applied' | 'pending_approval' | 'rejected' | 'stale' | 'failed'
export interface Change {
  seq: number
  id: string
  at: string
  by: 'you' | 'team' | 'app'
  status: ChangeStatus
  /** "Added the Web team", as the chart wrote it down. */
  summary: string
  reason: string
  /** What was asked for when it was made. */
  task: string
  added: string[]
  moved: string[]
  archived: string[]
}
const BY: Record<string, Change['by']> = { user: 'you', chat_agent: 'team', system: 'app' }
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [])
/** The change log, newest first. A row that only says "use what is there" changed nothing, and is left out. */
export async function fetchChanges(): Promise<Change[]> {
  return rows(await api.get<unknown>('/api/chart/changes?limit=500&newest=true'))
    .filter((r) => typeof r.seq === 'number' && r.decision !== 'reuse')
    .map((r) => ({
      seq: r.seq as number, id: text(r.id), at: text(r.at), by: BY[text(r.actor)] ?? 'app', status: text(r.status) as ChangeStatus,
      summary: text(r.summary), reason: text(r.reason), task: text(r.task_title), added: ids(r.added), moved: ids(r.moved), archived: ids(r.archived),
    }))
    .sort((a, b) => b.seq - a.seq)
}
/** What a yes to a waiting change would do, line by line; `refused` when the server would not take that yes now, and `taken` when another name would do. */
export async function fetchImpact(id: string): Promise<{ lines: string[]; refused: boolean; taken: boolean }> {
  const raw = await api.get<{ lines?: unknown; notes?: unknown }>(`/api/chart/changes/${encodeURIComponent(id)}/impact`)
  const notes = ids(raw?.notes)
  return { lines: [...ids(raw?.lines), ...notes], refused: notes.some((n) => /\ba yes would be refused\b/i.test(n)), taken: notes.some((n) => n.includes('“Call it”')) }
}
export const decideChange = (id: string, approve: boolean): Promise<unknown> => api.post(`/api/chart/changes/${encodeURIComponent(id)}/decision`, { approve })

export interface ChartNote {
  kind: 'overlap' | 'no_purpose' | 'quiet'
  nodes: Array<{ id: string; label: string }>
  words: string
  /** What to say to the Chief of Staff about it, '' when there is nothing to say. */
  say: string
}
export async function fetchChartNotes(): Promise<ChartNote[]> {
  const raw = await api.get<{ notes?: unknown }>('/api/chart/notes')
  return rows(raw?.notes)
    .filter((n) => text(n.words) !== '')
    .map((n) => ({ kind: n.kind as ChartNote['kind'], nodes: rows(n.nodes).map((x) => ({ id: text(x.id), label: text(x.label) })), words: text(n.words), say: text(n.say) }))
}

export const PURPOSE_CHARS = 300
/** Says what a team is for: one change of the chart, by you. The chart may have moved since it was read; then the change goes out once more on the new one. */
export async function putPurpose(team: string, purpose: string): Promise<void> {
  const send = async (): Promise<void> => {
    const { version } = await fetchChart()
    await api.post('/api/chart/changes', {
      kind: 'rearrange', schema_version: 1, id: 'chg-0001', task_id: 'webui', base_revision: version, reason: 'You said what the team is for.', reuses: [],
      ops: [{ op: 'rename', node: team, name: null, purpose: purpose.trim().slice(0, PURPOSE_CHARS) }], ts: 0,
    })
  }
  try {
    await send()
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 409) throw err
    await send()
  }
}
