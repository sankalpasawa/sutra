import { api } from './client'
import { outputBody } from './output'
import { decideBody } from './startDecide'
import { crumbParts } from './vaultCrumb'
import { AGENT_COLOR } from '../components/ui/Avatar'
import { agoLabel } from '../lib/ago'
import { prepareNoteBody } from '../lib/noteBody'
import type {
  AppInfo,
  AttentionItem,
  AgentKey,
  AttentionKind,
  GraphData,
  Project,
  ProjectStatus,
  ProviderStatus,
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
  }))
}

/** POST /api/projects (write → api.post attaches X-Sutra-Token). Returns the
 *  org-chat message id for the started project. */
export async function createProject(
  text: string,
  output: string | null = null,
  decide: boolean | null = null,
): Promise<{ message_id?: string; duplicate?: boolean }> {
  const raw = crypto.randomUUID ? crypto.randomUUID() : `web-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  const client_id = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
  // D517: the owner's output pick rides the request (StartBody.output); `auto` or no pick leaves the key out
  // the Decide for me switch rides it only when it is on (StartBody.decide_for_me)
  return api.post('/api/projects', { client_id, text, ...outputBody(output), ...decideBody(decide) })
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
  /** The agent that last wrote the note ("W-3", or a function: "identity"), when the run recorded one. */
  agent?: string
}
interface LiveRun {
  id?: string
  title?: string
  /** The notes the run holds (a struck row is not counted): more than `docs` lists when the block was cut. */
  count?: number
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

const enc = encodeURIComponent

const asList = <T,>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : [])

/** One note row as a tree node; a row with no path is no note. */
function noteNode(row: LiveRow): VaultNode | null {
  const path = typeof row.path === 'string' ? row.path : ''
  if (!path) return null
  const missing = row.missing === true
  return { key: path, kind: 'note', label: String(row.label ?? row.title ?? row.name ?? path), count: missing ? 0 : 1, noteId: path, missing, children: [] }
}

/** Pure: the server's grouped tree -> the node model. Keys: `d:<ref>` a department, `r:<ref>/<run>` a run, `a:<ref>/<run>/<agent>` the notes one agent
 *  wrote (only inside a run that two or more agents wrote notes in), `lib` (+ `lib:templates`,
 *  `lib:skills`), `notes`, `tr` (+ `tr:<ref>/<run>`), `unfiled`, and a note's own path. A path that is listed twice is kept once. */
export function buildVaultTree(raw: LiveTree): VaultTree {
  const parentOf = new Map<string, string | null>()
  const seen = new Set<string>()
  let rows = 0

  const note = (row: LiveRow, parent: string): VaultNode | null => {
    const node = noteNode(row)
    if (!node || seen.has(node.key)) return null
    seen.add(node.key)
    parentOf.set(node.key, parent)
    rows += 1
    return node
  }
  const notes = (list: LiveRow[] | undefined, parent: string): VaultNode[] =>
    asList(list)
      .map((r) => note(r, parent))
      .filter((n): n is VaultNode => n !== null)
  const group = (key: string, label: string, parent: string | null, children: VaultNode[]): VaultNode => {
    parentOf.set(key, parent)
    return { key, kind: 'group', label, count: children.reduce((n, c) => n + c.count, 0), children }
  }
  /** A run's notes: grouped by the agent that wrote each (`a:<ref>/<run>/<agent>`, in the order each agent first appears) when two or more agents wrote
   *  notes in the run; a note no agent is recorded for stays directly under the run, after the groups. One agent, or none, is today's flat list. */
  const notesByAgent = (list: LiveRow[] | undefined, runKey: string): VaultNode[] => {
    const kept: Array<{ node: VaultNode; agent: string }> = []
    for (const row of asList(list)) {
      const n = note(row, runKey)
      if (n) kept.push({ node: n, agent: typeof row.agent === 'string' ? row.agent.trim() : '' })
    }
    if (new Set(kept.map((k) => k.agent).filter(Boolean)).size < 2) return kept.map((k) => k.node)
    const groups = new Map<string, VaultNode>()
    const loose: VaultNode[] = []
    for (const { node, agent } of kept) {
      if (!agent) {
        loose.push(node)
        continue
      }
      let g = groups.get(agent)
      if (!g) {
        g = { key: `a:${runKey.slice(2)}/${agent}`, kind: 'agent', label: agent, count: 0, initials: initialsOf(agent), color: colorOfName(agent), children: [] }
        groups.set(agent, g)
        parentOf.set(g.key, runKey)
      }
      parentOf.set(node.key, g.key)
      g.children.push(node)
      g.count += node.count
    }
    return [...groups.values(), ...loose]
  }

  const roots: VaultNode[] = []
  for (const d of asList(raw.departments)) {
    const ref = String(d.ref ?? '')
    if (!ref) continue
    const key = `d:${ref}`
    const runs = asList(d.runs).map((r) => {
      const id = String(r.id ?? '')
      const runKey = `r:${ref}/${id}`
      // the server counts more notes than it listed: the rest is read a page at a time (`GET /api/vault/tree?run=`)
      const listed = asList(r.docs).length
      const loadedRows = asList(r.docs).filter((d) => d.missing !== true && typeof d.path === 'string' && d.path !== '').length
      const hasMore = id !== '' && typeof r.count === 'number' && r.count > loadedRows
      // a run that two or more agents wrote notes in is grouped by agent; a run with one agent, none, or notes still to read stays one flat list
      const kids = hasMore ? notes(r.docs, runKey) : notesByAgent(r.docs, runKey)
      const node = group(runKey, String(r.title ?? r.id ?? 'Run'), key, kids)
      if (hasMore) {
        node.count = r.count as number
        node.more = { ref: `run:${ref}/${id}`, offset: listed }
      }
      return node
    })
    roots.push(group(key, String(d.name ?? ref), null, runs))
  }
  // every note that belongs to no run sits in one top-level folder, whatever its department
  const unfiled = notes(raw.unfiled, 'unfiled')
  if (unfiled.length) roots.push(group('unfiled', 'Unfiled', null, unfiled))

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

/** The page size a run's next notes are read at (the route's own default, vault/library.py `PAGE_DEFAULT`). */
export const RUN_PAGE = 24

interface LiveRunPage {
  docs?: LiveRow[]
  /** Every row of the run, struck ones too. */
  total?: number
  offset?: number
}

/** One page of the notes the tree did not list for a run: `GET /api/vault/tree?run=<ref>&offset=&limit=` (read → no token). `next` is the
 *  offset of the page after this one, or null when the run has no more rows. */
export async function fetchVaultRunPage(ref: string, offset: number, limit: number = RUN_PAGE): Promise<{ nodes: VaultNode[]; next: number | null }> {
  const r = await api.get<LiveRunPage>(`/api/vault/tree?run=${enc(ref)}&offset=${offset}&limit=${limit}`)
  const rows = asList(r.docs)
  const nodes = rows.map(noteNode).filter((n): n is VaultNode => n !== null)
  const end = offset + rows.length
  return { nodes, next: rows.length > 0 && typeof r.total === 'number' && end < r.total ? end : null }
}

interface LiveDoc {
  path?: string
  title?: string
  kind?: string
  filing?: unknown
  frontmatter?: Record<string, unknown>
  meta?: { mtime?: number | null }
  content?: string
  linked_from?: Array<{ path?: string; title?: string; label?: string }>
}


const textOf = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')
/** The first two letters or digits of a name, upper-case: "W-3" is "W3", "identity" is "ID". */
const initialsOf = (name: string): string => name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase()
/** A stable colour for a name: the same agent is the same colour on every note. One of the five function agents ("identity", "Audit") has the colour it has in
 *  the session views (`AGENT_COLOR`); any other agent ("W-3") a colour of its own, from its name. */
const colorOfName = (name: string): string => {
  const fn = name.trim().toLowerCase()
  if (Object.prototype.hasOwnProperty.call(AGENT_COLOR, fn)) return AGENT_COLOR[fn as AgentKey]
  return vaultColor([...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7))
}

/** The chips of a note, from what the server says of it and nothing else: its kind, the agent that wrote it (coloured initials), the run, the
 *  version and when it was last written. A fact the server does not give is no chip. */
function noteChips(d: LiveDoc, kind: string): VaultChip[] {
  const fm = d.frontmatter ?? {}
  const filing = (d.filing ?? {}) as { agent?: { name?: unknown } | null; run?: { id?: unknown } | null }
  const chips: VaultChip[] = [{ label: kind, tone: 'type' }]
  const agent = textOf(fm.agent) || textOf(filing.agent?.name)
  if (agent) chips.push({ label: agent, tone: 'agent', initials: initialsOf(agent), color: colorOfName(agent) })
  const run = textOf(fm.run) || textOf(filing.run?.id)
  if (run) chips.push({ label: `run ${run}`, tone: 'plain' })
  const version = textOf(fm.version)
  if (version) chips.push({ label: `v${version}`, tone: 'plain' })
  const mtime = typeof fm.mtime === 'number' ? fm.mtime : (d.meta?.mtime ?? null)
  if (typeof mtime === 'number' && mtime > 0) chips.push({ label: `updated ${agoLabel(mtime, Date.now())}`, tone: 'plain' })
  return chips
}

/** GET /api/vault/doc?path= (read → no token): one note in the reader's shape. Its links, backlinks and local graph are loaded by
 *  `fetchVaultLinks` / `fetchVaultLocalGraph`; until they arrive the backlinks are the doc's own `linked_from` and the graph is the note alone. */
export async function fetchVaultNote(id: string): Promise<VaultNote> {
  const d = await api.get<LiveDoc>(`/api/vault/doc?path=${enc(id)}`)
  const self = String(d.path ?? id)
  const title = String(d.title ?? self)
  const kind = String(d.kind ?? (d.frontmatter?.kind as string | undefined) ?? 'note')
  const { lede, body } = prepareNoteBody(String(d.content ?? ''), title)
  const chips = noteChips(d, kind)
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
  kind?: string
  color?: number | string
  size?: number
  /** A cluster super-node (vault/graph.py `_super_node`): how many notes the group holds. */
  count?: number
}
interface LiveGraphEdge {
  source?: string
  target?: string
  kind?: string
}
interface LiveGraph {
  /** The global graph above `GRAPH_CLUSTER_ABOVE` notes: the nodes are `group:<group>` super-nodes, one per department / library / notes. */
  clustered?: boolean
  /** The group this answer opened (`?expand=`), else null. */
  expand?: string | null
  center?: string
  nodes?: LiveGraphNode[]
  edges?: LiveGraphEdge[]
}

/** Pure: a vault graph answer (local or global) -> the Three.js graph's data. The centre of a local graph is drawn larger. */
export function mapVaultGraph(g: LiveGraph): GraphData {
  return {
    nodes: asList(g.nodes).map((n) => {
      const notes = typeof n.count === 'number' && n.count >= 0 ? Math.trunc(n.count) : null
      const label = String(n.label ?? n.id ?? '')
      return {
        id: String(n.id ?? ''),
        // a cluster says how many notes it holds, and the bigger one is drawn bigger (1 for a single note, about 2 for 100 notes)
        label: notes === null ? label : `${label} (${notes.toLocaleString('en-US')})`,
        color: typeof n.color === 'number' ? vaultColor(n.color) : String(n.color ?? '#8A8D86'),
        size:
          typeof n.size === 'number' ? n.size
          : notes !== null ? Math.min(2.2, 1 + Math.log10(Math.max(notes, 1)) * 0.5)
          : g.center !== undefined && n.id === g.center ? 1.3
          : undefined,
        group: n.group ? String(n.group) : undefined,
        kind: n.kind ? String(n.kind) : undefined,
      }
    }),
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

/** The whole-corpus graph as the server answered it: above `GRAPH_CLUSTER_ABOVE` notes it is one super-node per group (`clustered`), and
 *  `expand` names the group an answer opened. */
export interface VaultGlobalGraph {
  graph: GraphData
  clustered: boolean
  expand: string | null
}

/** A cluster's id is `group:<group>` (vault/graph.py `_super_node`); the group is what `?expand=` takes. null for a note or any other node. */
export const clusterGroupOf = (nodeId: string): string | null => (nodeId.startsWith('group:') && nodeId.length > 6 ? nodeId.slice(6) : null)

/** GET /api/vault/graph?scope=global[&expand=<group>] (read → no token). Without `expand` a clustered corpus answers its groups; with it,
 *  that group's notes and the other groups as clusters. A corpus under the cap answers every note and ignores `expand`. */
export async function fetchVaultGlobalGraph(expand: string | null = null): Promise<VaultGlobalGraph> {
  const raw = await api.get<LiveGraph>(`/api/vault/graph?scope=global${expand ? `&expand=${enc(expand)}` : ''}`)
  return { graph: mapVaultGraph(raw), clustered: raw.clustered === true, expand: typeof raw.expand === 'string' && raw.expand !== '' ? raw.expand : null }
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
