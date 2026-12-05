import { api } from './client'
import { outputBody } from './output'
import { crumbParts } from './vaultCrumb'
import { prepareNoteBody } from '../lib/noteBody'
import type {
  AppInfo,
  AtomState,
  AttentionItem,
  AttentionKind,
  Decision,
  DecisionTarget,
  GraphData,
  Project,
  ProjectDetail,
  ProjectStatus,
  StatusTone,
  WorkAtom,
  WorkPhase,
  ProviderStatus,
  Skill,
  SkillRule,
  SkillTag,
  Template,
  Usage,
  VaultChip,
  VaultNote,
  VaultRef,
  VaultNode,
  VaultSearchPage,
  VaultTree,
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
export async function createProject(text: string, output: string | null = null): Promise<{ message_id?: string; duplicate?: boolean }> {
  const raw = crypto.randomUUID ? crypto.randomUUID() : `web-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  const client_id = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
  // D517: the owner's output pick rides the request (StartBody.output); `auto` or no pick leaves the key out
  return api.post('/api/projects', { client_id, text, ...outputBody(output) })
}

/* ---------------- vault (read-only /api/vault/*, SUTRA_VAULT_V1) ----------------
 * The wire shapes are in sutra_app/orchestrator/vault/tree.py and service.py. The tree is a model with a parent map (so a
 * selection can open exactly its ancestors); a note's filing is OBJECTS (`crumbParts` reads them, never stringifies one);
 * its links, backlinks and local graph come from /api/vault/links and /api/vault/graph, which the doc response does not carry. */
const VAULT_PALETTE = ['#B3412E', '#2C6B45', '#3D5A80', '#93500E', '#5B4B8A', '#8A8D86']
const vaultColor = (n: number): string => VAULT_PALETTE[((n % VAULT_PALETTE.length) + VAULT_PALETTE.length) % VAULT_PALETTE.length]

interface LiveRow {
  path?: string
  title?: string
  label?: string
  name?: string
  missing?: boolean
  department?: string
}
interface LiveRun {
  id?: string
  title?: string
  docs?: LiveRow[]
}
interface LiveDept {
  ref?: string
  name?: string
  runs?: LiveRun[]
}
interface LiveTranscripts {
  run?: string
  dept?: string
  title?: string
  docs?: LiveRow[]
}
export interface LiveTree {
  departments?: LiveDept[]
  unfiled?: LiveRow[]
  library?: { templates?: LiveRow[]; skills?: LiveRow[] }
  notes?: LiveRow[]
  transcripts?: LiveTranscripts[]
  doc_rows?: number
  truncated?: boolean
}

const asList = <T,>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : [])

/** Pure: the server's grouped tree -> the node model. Keys: `d:<ref>` a department, `r:<ref>/<run>` a run, `lib` (+ `lib:templates`,
 *  `lib:skills`), `notes`, `tr` (+ `tr:<ref>/<run>`), `unfiled`, and a note's own path. A path that is listed twice is kept once. */
export function buildVaultTree(raw: LiveTree): VaultTree {
  const parentOf = new Map<string, string | null>()
  const seen = new Set<string>()
  let rows = 0

  const note = (row: LiveRow, parent: string): VaultNode | null => {
    const path = typeof row.path === 'string' ? row.path : ''
    if (!path || seen.has(path)) return null
    seen.add(path)
    parentOf.set(path, parent)
    const missing = row.missing === true
    rows += 1
    return { key: path, kind: 'note', label: String(row.label ?? row.title ?? row.name ?? path), count: missing ? 0 : 1, noteId: path, missing, children: [] }
  }
  const notes = (list: LiveRow[] | undefined, parent: string): VaultNode[] =>
    asList(list)
      .map((r) => note(r, parent))
      .filter((n): n is VaultNode => n !== null)
  const group = (key: string, label: string, parent: string | null, children: VaultNode[]): VaultNode => {
    parentOf.set(key, parent)
    return { key, kind: 'group', label, count: children.reduce((n, c) => n + c.count, 0), children }
  }

  const unfiledOf = new Map<string, LiveRow[]>()
  for (const row of asList(raw.unfiled)) {
    const ref = String(row.department ?? '')
    unfiledOf.set(ref, [...(unfiledOf.get(ref) ?? []), row])
  }

  const roots: VaultNode[] = []
  for (const d of asList(raw.departments)) {
    const ref = String(d.ref ?? '')
    if (!ref) continue
    const key = `d:${ref}`
    const runs = asList(d.runs).map((r) => {
      const runKey = `r:${ref}/${String(r.id ?? '')}`
      return group(runKey, String(r.title ?? r.id ?? 'Run'), key, notes(r.docs, runKey))
    })
    const own = notes(unfiledOf.get(ref), key)
    unfiledOf.delete(ref)
    roots.push(group(key, String(d.name ?? ref), null, [...runs, ...own]))
  }
  const orphans = [...unfiledOf.values()].flat()
  if (orphans.length) roots.push(group('unfiled', 'Unfiled', null, notes(orphans, 'unfiled')))

  const lib = raw.library ?? {}
  const libParts: VaultNode[] = []
  for (const [part, label, list] of [
    ['templates', 'Templates', lib.templates],
    ['skills', 'Skills', lib.skills],
  ] as const) {
    const key = `lib:${part}`
    const kids = notes(list, key)
    if (kids.length) libParts.push(group(key, label, 'lib', kids))
  }
  if (libParts.length) roots.push(group('lib', 'Library', null, libParts))

  const owner = notes(raw.notes, 'notes')
  if (owner.length) roots.push(group('notes', 'Notes', null, owner))

  const trRuns: VaultNode[] = []
  for (const t of asList(raw.transcripts)) {
    const key = `tr:${String(t.dept ?? '')}/${String(t.run ?? '')}`
    const kids = notes(t.docs, key)
    if (kids.length) trRuns.push(group(key, String(t.title ?? t.run ?? 'Run'), 'tr', kids))
  }
  if (trRuns.length) roots.push(group('tr', 'Transcripts', null, trRuns))

  return { roots, parentOf, truncated: raw.truncated === true, rows: typeof raw.doc_rows === 'number' ? raw.doc_rows : rows }
}

/** GET /api/vault/tree (read → no token): the tree as a node model. */
export async function fetchVaultTree(): Promise<VaultTree> {
  return buildVaultTree(await api.get<LiveTree>('/api/vault/tree'))
}

interface LiveDoc {
  path?: string
  title?: string
  kind?: string
  filing?: unknown
  frontmatter?: Record<string, unknown>
  content?: string
  linked_from?: Array<{ path?: string; title?: string; label?: string }>
}

const enc = encodeURIComponent

/** GET /api/vault/doc?path= (read → no token): one note in the reader's shape. Its links, backlinks and local graph are loaded by
 *  `fetchVaultLinks` / `fetchVaultLocalGraph`; until they arrive the backlinks are the doc's own `linked_from` and the graph is the note alone. */
export async function fetchVaultNote(id: string): Promise<VaultNote> {
  const d = await api.get<LiveDoc>(`/api/vault/doc?path=${enc(id)}`)
  const self = String(d.path ?? id)
  const title = String(d.title ?? self)
  const kind = String(d.kind ?? (d.frontmatter?.kind as string | undefined) ?? 'note')
  const { lede, body } = prepareNoteBody(String(d.content ?? ''), title)
  const chips: VaultChip[] = [{ label: kind, tone: 'type' }]
  if (d.frontmatter?.version) chips.push({ label: `v${String(d.frontmatter.version)}`, tone: 'plain' })
  const backlinks: VaultRef[] = asList(d.linked_from)
    .filter((b) => typeof b.path === 'string' && b.path !== '')
    .map((b) => ({ id: String(b.path), title: String(b.label ?? b.title ?? b.path), note: 'links here' }))
  return {
    id: self,
    title,
    crumb: crumbParts(d.filing).join(' / '),
    chips,
    lede,
    body,
    links: [],
    backlinks,
    graph: { nodes: [{ id: self, label: title, color: vaultColor(2), size: 1.3 }], edges: [] },
  }
}

interface LiveLinks {
  outgoing?: Array<{ target?: string; type?: string; title?: string; kind?: string; relation?: string; resolved?: boolean }>
  backlinks?: Array<{ source?: string; title?: string; kind?: string; relation?: string; quote?: string | null }>
}
const phrase = (s: string | undefined, fallback: string): string => (s ? s.replace(/_/g, ' ') : fallback)

/** GET /api/vault/links?path= (read → no token): the notes this note links to (a link that resolves to a note) and the notes that link here. */
export async function fetchVaultLinks(id: string): Promise<{ links: VaultRef[]; backlinks: VaultRef[] }> {
  const d = await api.get<LiveLinks>(`/api/vault/links?path=${enc(id)}`)
  const once = (rows: VaultRef[]): VaultRef[] => rows.filter((r, i) => rows.findIndex((o) => o.id === r.id) === i)
  const links = asList(d.outgoing)
    .filter((e) => e.type === 'note' && e.resolved === true && typeof e.target === 'string' && e.target !== '')
    .map((e) => ({ id: String(e.target), title: String(e.title ?? e.target), note: phrase(e.relation ?? e.kind, 'links to') }))
  const backlinks = asList(d.backlinks)
    .filter((b) => typeof b.source === 'string' && b.source !== '')
    .map((b) => ({ id: String(b.source), title: String(b.title ?? b.source), note: b.quote ? String(b.quote) : phrase(b.relation ?? b.kind, 'links here') }))
  return { links: once(links), backlinks: once(backlinks) }
}

interface LiveGraphNode {
  id?: string
  label?: string
  group?: string
  color?: number | string
  size?: number
}
interface LiveGraphEdge {
  source?: string
  target?: string
  kind?: string
}
interface LiveGraph {
  center?: string
  nodes?: LiveGraphNode[]
  edges?: LiveGraphEdge[]
}

/** Pure: a vault graph answer (local or global) -> the Three.js graph's data. The centre of a local graph is drawn larger. */
export function mapVaultGraph(g: LiveGraph): GraphData {
  return {
    nodes: asList(g.nodes).map((n) => ({
      id: String(n.id ?? ''),
      label: String(n.label ?? n.id ?? ''),
      color: typeof n.color === 'number' ? vaultColor(n.color) : String(n.color ?? '#8A8D86'),
      size: typeof n.size === 'number' ? n.size : g.center !== undefined && n.id === g.center ? 1.3 : undefined,
      group: n.group ? String(n.group) : undefined,
    })),
    edges: asList(g.edges).map((e) => ({
      source: String(e.source ?? ''),
      target: String(e.target ?? ''),
      kind: e.kind === 'wikilink' ? 'wikilink' : 'relation',
    })),
  }
}

/** GET /api/vault/graph?scope=local&path= (read → no token): the note and its neighbours. */
export async function fetchVaultLocalGraph(id: string): Promise<GraphData> {
  return mapVaultGraph(await api.get<LiveGraph>(`/api/vault/graph?scope=local&path=${enc(id)}`))
}

/** GET /api/vault/graph?scope=global (read → no token). */
export async function fetchVaultGlobalGraph(): Promise<GraphData> {
  return mapVaultGraph(await api.get<LiveGraph>('/api/vault/graph?scope=global'))
}

/** GET /api/vault/resolve?ref=&source= (read → no token): the path a `[[wikilink]]` names, or null when it names no note
 *  (a department, a run) . A name that matches nothing is the server's 404, which rejects. */
export async function fetchVaultResolve(ref: string, source: string): Promise<string | null> {
  const from = source ? `&source=${enc(source)}` : ''
  const r = await api.get<{ target?: { type?: string; path?: string } }>(`/api/vault/resolve?ref=${enc(ref)}${from}`)
  return r.target?.type === 'doc' && typeof r.target.path === 'string' && r.target.path !== '' ? r.target.path : null
}

interface LiveSearch {
  query?: string
  documents?: Array<{ path?: string; title?: string; label?: string; filing?: { department?: string | null; run?: string | null }; snippet?: string }>
  counts?: { documents?: number }
}

/** GET /api/vault/search?q=&offset=&limit= (read → no token): one page of hits, title hits first, with the whole count. */
export async function fetchVaultSearch(q: string, offset: number, limit: number): Promise<VaultSearchPage> {
  const r = await api.get<LiveSearch>(`/api/vault/search?q=${enc(q)}&offset=${offset}&limit=${limit}`)
  const hits = asList(r.documents)
    .filter((d) => typeof d.path === 'string' && d.path !== '')
    .map((d) => ({
      id: String(d.path),
      title: String(d.label ?? d.title ?? d.path),
      where: [d.filing?.department, d.filing?.run].filter((s): s is string => typeof s === 'string' && s !== '').join(' / '),
      snippet: String(d.snippet ?? ''),
    }))
  return { query: q, total: typeof r.counts?.documents === 'number' ? r.counts.documents : offset + hits.length, hits }
}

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

/** GET /api/usage?include_stub=0 (read → no token). Totals + rows (snake_case → camel). The offline demo's own rows
 *  (provider `stub`) are left out of both, as in Logs (orchestrator/api/usage.py: `include_stub`, false by default). */
export async function fetchUsage(): Promise<Usage> {
  const res = await api.get<{ rows?: Array<Record<string, any>>; totals?: Record<string, any> }>('/api/usage?include_stub=0')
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

/* ---------------- project page (GET /api/projects/{id}, SUTRA_NODES_V1) ----------------
 * `snapshot()` (sutra_app/orchestrator/projects.py): the project row, its nodes (planner /
 * worker / reviewer steps), spend, open approvals and the open questions a step's own
 * engine asked. `/messages` is the inter-step hand-off log (node-message/1), not a chat.
 * Mapped faithfully: no invented agents, files or documents. */
interface LiveNode {
  id: string
  role?: string
  title?: string
  state?: string
  failure_reason?: string
}
interface LiveStepQuestion {
  message_id: number
  text?: string
  options?: string[]
}
interface LiveApproval {
  id: string
  status?: string
  request?: Record<string, unknown>
}
export interface LiveProjectSnapshot {
  project: { id: string; title?: string; status: string; paused?: boolean; budget_usd?: number | null }
  nodes?: LiveNode[]
  spend?: { calls?: number; usd?: number | null }
  approvals?: LiveApproval[]
  questions?: LiveStepQuestion[]
  request?: string
  /** The frozen cap table (projects.py snapshot: top-level `caps` = project.caps). `plan` lists the
   *  project's steps, each with the `dept` it runs in; a single-team project (D426) has one dept. */
  caps?: { plan?: Array<{ dept?: string }> }
}

/** The project's team/dept id, from the first plan step that names one. Undefined before the plan
 *  is frozen (a new project still planning) — callers then show an honest empty/error state. */
function deptOf(s: LiveProjectSnapshot): string | undefined {
  return (s.caps?.plan ?? []).map((p) => p.dept).find((d): d is string => Boolean(d))
}
export interface LiveNodeMessage {
  seq: number
  kind?: string
  from?: { node_id?: string }
  to?: { node_id?: string }
}

/** The backend's 8 project statuses → the page's label and pill tone. */
const PROJECT_STATUS: Record<string, [string, StatusTone]> = {
  planning: ['Planning', 'building'],
  awaiting_approval: ['Waiting for you', 'waiting'],
  running: ['Building', 'building'],
  reviewing: ['Checking the work', 'building'],
  done: ['Done', 'done'],
  done_with_open_items: ['Done, with open items', 'done'],
  stopped: ['Stopped', 'waiting'],
  failed: ['Failed', 'waiting'],
}
const STEP_WORKING = new Set(['leased', 'running', 'handing_off'])
const STEP_ENDED = new Set(['failed', 'cancelled', 'expired'])

const stepState = (state?: string): AtomState =>
  state === 'done' ? 'done' : STEP_WORKING.has(state ?? '') ? 'working' : 'todo'

function handoffLine(m: LiveNodeMessage, names: Map<string, string>): string {
  const from = names.get(m.from?.node_id ?? '') ?? 'A step'
  const to = names.get(m.to?.node_id ?? '') ?? 'the next step'
  switch (m.kind) {
    case 'handoff':
      return `${from} handed its work to ${to}`
    case 'verdict':
      return `${from} checked the work`
    case 'gate_request':
      return `${from} asked to go ahead`
    case 'gate_decision':
      return `${from} got the go-ahead answer`
    default:
      return `${from}: ${m.kind ?? 'update'}`
  }
}

function approvalTitle(a: LiveApproval): string {
  const r = a.request ?? {}
  const what = String(r.what ?? r.summary ?? r.action ?? r.label ?? '').trim()
  return what ? `A step asks your permission: ${what}` : 'A step needs your permission to go on.'
}

/** Pure: the backend snapshot (+ its hand-off log) → the project page's shape. */
export function mapProjectSnapshot(s: LiveProjectSnapshot, messages: LiveNodeMessage[] = []): ProjectDetail {
  const p = s.project
  const [status, statusTone]: [string, StatusTone] = p.paused
    ? ['Paused', 'waiting']
    : (PROJECT_STATUS[p.status] ?? [p.status.replace(/_/g, ' '), 'building'])
  const steps = (s.nodes ?? []).filter((n) => n.role !== 'planner')
  const names = new Map(steps.map((n, i) => [n.id, n.title?.trim() || `Step ${i + 1}`] as [string, string]))
  const atom = (n: LiveNode, i: number): WorkAtom => {
    const ended = STEP_ENDED.has(n.state ?? '') ? ` (${n.state}${n.failure_reason ? `: ${n.failure_reason}` : ''})` : ''
    return {
      n: String(i + 1).padStart(2, '0'),
      title: `${names.get(n.id) ?? `Step ${i + 1}`}${ended}`,
      worker: n.role === 'reviewer' ? 'Audit' : 'Builder',
      state: stepState(n.state),
    }
  }
  const builders = steps.filter((n) => n.role !== 'reviewer')
  const checkers = steps.filter((n) => n.role === 'reviewer')
  const work: WorkPhase[] = [
    { label: 'Build', atoms: builders.map((n, i) => atom(n, i)) },
    { label: 'Check', atoms: checkers.map((n, i) => atom(n, builders.length + i)) },
  ].filter((ph) => ph.atoms.length > 0)

  const request = (s.request ?? '').trim()
  const name = p.title?.trim() || 'Untitled project'
  const question = (s.questions ?? [])[0]
  const approval = (s.approvals ?? []).find((a) => (a.status ?? 'open') === 'open')
  let decision: Decision | undefined
  if (question) {
    decision = {
      title: question.text?.trim() || 'The team has a question for you',
      options: (question.options ?? []).map((o) => ({ title: o, detail: '' })),
      answer: { kind: 'question', projectId: p.id, id: String(question.message_id) },
    }
  } else if (approval) {
    decision = {
      title: approvalTitle(approval),
      options: [
        { title: 'Allow once', detail: 'Just this time.' },
        { title: 'Allow for this project', detail: 'For the rest of this project.' },
        { title: 'Deny', detail: 'The step does not get it.' },
      ],
      answer: { kind: 'approval', projectId: p.id, id: approval.id },
    }
  }

  return {
    id: p.id,
    deptId: deptOf(s),
    name,
    breadcrumb: name,
    type: 'agent',
    status,
    statusTone,
    partsDone: steps.filter((n) => n.state === 'done').length,
    partsTotal: steps.length,
    spent: Number(s.spend?.usd ?? 0),
    budget: Number(p.budget_usd ?? 0),
    agents: [],
    files: [],
    doc: {
      id: 'request',
      title: 'Your request',
      version: '',
      byline: 'What you asked for — the team works from this.',
      sections: request
        ? [{ heading: 'The brief', body: request.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean) }]
        : [],
    },
    work,
    chat: {
      who: 'Identity',
      blurb: 'Keeps the team on your brief',
      messages: request ? [{ id: 'request', role: 'user', text: request }] : [],
      log: messages.slice(-12).map((m) => ({ id: `seq-${m.seq}`, text: handoffLine(m, names) })),
    },
    asha: decision ? { who: 'Asha', blurb: 'Waiting for you', messages: [], log: [], decision } : undefined,
  }
}

/** GET /api/projects/{id} (+ its hand-off log). Rejects with ApiError(404) for a
 *  project that does not exist; the log is best-effort. */
export async function fetchProjectDetail(id: string): Promise<ProjectDetail> {
  const path = `/api/projects/${encodeURIComponent(id)}`
  const [snapshot, messages] = await Promise.all([
    api.get<LiveProjectSnapshot>(path),
    api.get<LiveNodeMessage[]>(`${path}/messages?limit=100`).catch((): LiveNodeMessage[] => []),
  ])
  return mapProjectSnapshot(snapshot, Array.isArray(messages) ? messages : [])
}

/** POST the owner's answer (write → token attached): a step's question takes the
 *  1-based option; an approval takes allow_once / allow_project / deny. */
export async function answerDecision(target: DecisionTarget, optionIndex: number): Promise<void> {
  const path = `/api/projects/${encodeURIComponent(target.projectId)}`
  if (target.kind === 'question') {
    await api.post(`${path}/questions/${encodeURIComponent(target.id)}/answer`, { option: optionIndex + 1 })
    return
  }
  const decisions = ['allow_once', 'allow_project', 'deny'] as const
  await api.post(`${path}/approvals/${encodeURIComponent(target.id)}`, { decision: decisions[optionIndex] ?? 'deny' })
}

/* ---------------- library (the vault's library: GET /api/vault/tree, SUTRA_VAULT_V1) ----------------
 * J2's own /api/library and /api/catalog are per department (400 dept_required), so the
 * app-wide library is the vault's `library` section: every template (`generic` = the base
 * of its artifact, `specialised` = extended from it) and every skill, whose rules live in
 * its own document as "- **always**: …" lines under "## <Function>". Nothing invented:
 * no authors, no reuse counts. */
const ARTIFACT_LABEL: Record<string, string> = {
  agent_hld: 'Agent HLD',
  agent_lld: 'Agent LLD',
  agent_prd: 'Agent PRD',
  business_report: 'Business report',
  design: 'Design',
  hld: 'HLD',
  lld: 'LLD',
  prd: 'PRD',
  website: 'Website',
}
const artifactLabel = (a?: string): string => (a ? (ARTIFACT_LABEL[a] ?? a.replace(/_/g, ' ')) : 'Template')

export interface LiveLibraryItem {
  path?: string
  id?: string
  title?: string
  label?: string
  name?: string
  kind?: string
  artifact?: string
  version?: number
  template_kind?: string
}

/** Pure: the vault library's templates → Library cards (bases first, then by type, then name). */
export function mapLibraryTemplates(items: LiveLibraryItem[]): Template[] {
  const isBase = (x: LiveLibraryItem): boolean => x.template_kind === 'generic'
  return items
    .filter((x) => (x.kind ?? 'template') === 'template')
    .sort(
      (a, b) =>
        Number(isBase(b)) - Number(isBase(a)) ||
        artifactLabel(a.artifact).localeCompare(artifactLabel(b.artifact)) ||
        String(a.title ?? '').localeCompare(String(b.title ?? '')),
    )
    .map((x) => ({
      id: String(x.path ?? x.id ?? ''),
      type: artifactLabel(x.artifact),
      name: String(x.title ?? x.label ?? x.name ?? x.path ?? 'Template'),
      meta: isBase(x)
        ? `The base every ${artifactLabel(x.artifact)} template extends`
        : `Extends ${x.artifact ?? 'its'}/generic`,
      version: `v${x.version ?? 1}`,
      ...(isBase(x) ? {} : { action: 'extended' as const }),
    }))
}

const RULE_LINE = /^\s*[-*]\s*\*\*(always|ask|never)\*\*\s*:\s*(.+?)\s*$/i

/** Pure: a skill document → its tagged rules, each led by the function it guides. */
export function parseSkill(content: string): { rules: SkillRule[]; functions: string[] } {
  const rules: SkillRule[] = []
  const functions: string[] = []
  let fn = ''
  for (const line of content.split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      fn = heading[1]
      continue
    }
    const rule = RULE_LINE.exec(line)
    if (!rule) continue
    if (fn && !functions.includes(fn)) functions.push(fn)
    rules.push({ tag: rule[1].toLowerCase() as SkillTag, text: fn ? `${fn} — ${rule[2]}` : rule[2] })
  }
  return { rules, functions }
}

/** The app-wide library: the vault's templates and skills (each skill's rules read from its own document). */
export async function fetchLibrary(): Promise<{ templates: Template[]; skills: Skill[] }> {
  const tree = await api.get<{ library?: { templates?: LiveLibraryItem[]; skills?: LiveLibraryItem[] } }>('/api/vault/tree')
  const lib = tree.library ?? {}
  const skills = await Promise.all(
    (lib.skills ?? []).map(async (s): Promise<Skill> => {
      const path = String(s.path ?? s.id ?? '')
      const doc = await api.get<LiveDoc>(`/api/vault/doc?path=${encodeURIComponent(path)}`).catch((): LiveDoc => ({}))
      const { rules, functions } = parseSkill(String(doc.content ?? ''))
      return {
        id: path,
        fn: functions.length ? `${functions.length} function${functions.length === 1 ? '' : 's'}` : 'Skill',
        name: String(s.title ?? s.label ?? s.name ?? 'Skill'),
        version: '',
        rules,
      }
    }),
  )
  return { templates: mapLibraryTemplates(lib.templates ?? []), skills }
}

/* ---------------- org chart (GET /api/chart) → the Agent Org graph ---------------- */
export interface LiveChartNode {
  id: string
  kind?: string
  name?: string
  parent_id?: string | null
}
const CHART_COLOR: Record<string, string> = { root: '#9a4a2f', department: '#3D5A80', division: '#2C6B45' }
const CHART_SIZE: Record<string, number> = { root: 1.6, department: 1.2, division: 0.95 }

/** Pure: the org chart → a graph — every unit a node, every parent link an edge. */
export function mapOrgChart(nodes: LiveChartNode[]): GraphData {
  const ids = new Set(nodes.map((n) => n.id))
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      label: n.name?.trim() || n.id,
      color: CHART_COLOR[n.kind ?? ''] ?? '#8A8D86',
      size: CHART_SIZE[n.kind ?? ''] ?? 0.85,
      group: n.kind,
    })),
    edges: nodes
      .filter((n) => n.parent_id && ids.has(n.parent_id))
      .map((n) => ({ source: String(n.parent_id), target: n.id, kind: 'relation' as const })),
  }
}

/** GET /api/chart (read → no token). */
export async function fetchOrgChart(): Promise<GraphData> {
  const chart = await api.get<{ nodes?: LiveChartNode[] }>('/api/chart')
  return mapOrgChart(Array.isArray(chart.nodes) ? chart.nodes : [])
}
