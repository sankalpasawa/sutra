/** Shapes the UI reads from the backend. Session ids are opaque strings over
 *  HTTP (architecture doc). These mirror the concept deck; exact API payloads
 *  are reconciled in the backend-wiring chunk. */

/** Maps to the sidebar status dot: running=green, attention=amber, idle=grey. */
export type ProjectStatus = 'running' | 'attention' | 'idle'

export interface Project {
  /** Opaque id from the backend. */
  id: string
  name: string
  status: ProjectStatus
  /** Optional user section this project is filed under. */
  sectionId?: string
}

export interface Section {
  id: string
  name: string
}

export interface NavCounts {
  /** Items waiting in Attention. */
  attention: number
}

/* ---------------- attention (owner inbox across projects) ---------------- */

/** What is waiting: a plain question, an approval gate, a decision between
 *  options, or work blocked on the owner. Drives the chip colour + verb. */
export type AttentionKind = 'question' | 'approval' | 'decision' | 'blocked'

export interface AttentionItem {
  id: string
  kind: AttentionKind
  /** The project it came from — used to group and to open the project. */
  projectId: string
  projectName: string
  /** Who is asking: an agent name (Asha, Identity, Priority…). */
  from: string
  worker?: string
  /** The ask, one line. */
  title: string
  detail?: string
  /** How long it has waited, e.g. "4m", "2h". */
  waited?: string
}

/* ---------------- project detail (General / Agent / Website) ---------------- */

/** The five function agents (architecture doc). */
export type AgentKey = 'identity' | 'adaptation' | 'priority' | 'coordination' | 'audit'
export type AgentState = 'done' | 'working' | 'idle'
export interface Agent {
  key: AgentKey
  name: string
  worker: string
  blurb: string
  state: AgentState
}

export type FileGroup = 'documents' | 'code' | 'results'
export interface ProjectFile {
  id: string
  name: string
  group: FileGroup
  meta: string
}

export interface DocSection {
  heading: string
  body: string[]
}
export interface ProjectDoc {
  id: string
  title: string
  version: string
  byline: string
  check?: string
  sections: DocSection[]
}

export type AtomState = 'done' | 'working' | 'todo'
export interface WorkAtom {
  n: string
  title: string
  worker: string
  state: AtomState
}
export interface WorkPhase {
  label: string
  atoms: WorkAtom[]
}

export type ChatRole = 'user' | 'agent'
export interface ChatMessage {
  id: string
  role: ChatRole
  text: string
}
/** The short progress bullets under the chat. */
export interface ChatLogLine {
  id: string
  text: string
}
export interface DecisionOption {
  title: string
  detail: string
}
/** Where a decision's answer goes (live projects): a step's own question, by its
 *  chat message id, or an approval at a gate, by its approval id. */
export interface DecisionTarget {
  kind: 'question' | 'approval'
  projectId: string
  id: string
}
export interface Decision {
  title: string
  options: DecisionOption[]
  /** Set for a live project: choosing an option POSTs the answer here. */
  answer?: DecisionTarget
}
export interface ChatThread {
  who: string
  blurb: string
  messages: ChatMessage[]
  log: ChatLogLine[]
  decision?: Decision
}

export type ProjectType = 'agent' | 'website'
export type StatusTone = 'building' | 'waiting' | 'done'
export interface ProjectDetail {
  id: string
  /** The project's team/dept id (the key for /api/teams/{dept}/* context and the team chat).
   *  From the frozen plan's caps; undefined for a brand-new project still being planned. */
  deptId?: string
  name: string
  breadcrumb: string
  type: ProjectType
  status: string
  statusTone: StatusTone
  partsDone: number
  partsTotal: number
  spent: number
  budget: number
  agents: Agent[]
  files: ProjectFile[]
  doc: ProjectDoc
  work: WorkPhase[]
  /** The General tab's chat (Identity). */
  chat: ChatThread
  /** The Agent/Website tabs' chat (Asha, the Client Lead) — carries decisions. */
  asha?: ChatThread
}

/* ---------------- library (templates + skills) ---------------- */

export type LibraryAction = 'reused' | 'extended' | 'created'
export interface Template {
  id: string
  type: string
  name: string
  meta: string
  version: string
  /** who made it — only when the library records it (live templates do not) */
  by?: string
  /** how it came to be — live: 'extended' for a template specialised from its generic base */
  action?: LibraryAction
}
export type SkillTag = 'always' | 'ask' | 'never'
export interface SkillRule {
  tag: SkillTag
  text: string
}
export interface Skill {
  id: string
  fn: string
  name: string
  version: string
  rules: SkillRule[]
  by?: string
  action?: LibraryAction
}

/* ---------------- graph (Three.js views) ---------------- */

export interface GraphNode {
  id: string
  label: string
  /** CSS color (department / agent hue). */
  color: string
  /** Cluster key (department) for the global graph. */
  group?: string
  /** Relative node size, 1 = default. */
  size?: number
}
export interface GraphEdge {
  source: string
  target: string
  kind?: 'wikilink' | 'relation'
}
export interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/* ---------------- vault (deck screen 11; read-only /api/vault/*) ---------------- */

export interface VaultChip {
  label: string
  /** 'type' = the kind pill (blue); 'agent' = carries initials + color; else plain. */
  tone?: 'type' | 'agent' | 'plain'
  color?: string
  initials?: string
}
/** The old tree shapes. Only `data/mock.ts` (the sample vault) still builds them; the live tree is `VaultTree`. They go with
 *  that mock when the mock-elimination work deletes it. */
export interface VaultNoteRef {
  id: string
  title: string
}
export interface VaultAgentGroup {
  label: string
  initials: string
  color: string
  notes: VaultNoteRef[]
}
export interface VaultTreeDept {
  dept: string
  icon?: 'folder' | 'unfiled'
  agents: VaultAgentGroup[]
  collapsed?: boolean
}

/** One node of the vault tree (GET /api/vault/tree): a group (a department, a run, the library, ...) or a note. `key` is stable
 *  and unique: `d:<ref>`, `r:<ref>/<run>`, `lib`, `lib:templates`, `lib:skills`, `notes`, `tr`, `tr:<ref>/<run>`, or a note's own path. */
export interface VaultNode {
  key: string
  kind: 'group' | 'note'
  label: string
  /** The notes under a group (struck rows are not counted); 1 for a note, 0 for a struck one. */
  count: number
  /** A note: its vault path (what `?note=` carries). */
  noteId?: string
  /** A note the engine lists and the disk lacks: drawn struck, not openable. */
  missing?: boolean
  children: VaultNode[]
}
export interface VaultTree {
  roots: VaultNode[]
  /** Every node key (a group's key or a note's path) -> its parent's key, `null` for a root: `ancestorsOf` walks it. */
  parentOf: ReadonlyMap<string, string | null>
  /** The server folded the tree to its newest rows. */
  truncated: boolean
  /** Rows the tree lists. */
  rows: number
}
/** One hit of GET /api/vault/search. */
export interface VaultHit {
  id: string
  title: string
  /** "Department / Run" of the note, '' when it is filed nowhere. */
  where: string
  snippet: string
}
export interface VaultSearchPage {
  query: string
  /** The whole number of hits (`counts.documents`), not this page's. */
  total: number
  hits: VaultHit[]
}
export interface VaultRef {
  id: string
  title: string
  /** context line — a role ("Audit · W-9"), a skill note, or a quoted backlink. */
  note: string
}
export interface VaultNote {
  id: string
  title: string
  crumb: string
  chips: VaultChip[]
  lede: string
  /** markdown-ish body with [[wikilinks]] and #tags. */
  body: string
  links: VaultRef[]
  backlinks: VaultRef[]
  graph: GraphData
}

/* ---------------- settings & logs (usage, providers, app info) ---------------- */

export interface ProviderToday {
  calls: number
  tokens: number
  usd: number
}
export interface ProviderHealth {
  state: string
  reason?: string | null
}
/** One AI connector (claude / codex) as /api/connectors/status reports it. */
export interface ProviderStatus {
  name: string
  installed: boolean
  version?: string | null
  signedIn: boolean
  method?: string
  detail?: string
  health: ProviderHealth
  today: ProviderToday
}
export interface UsageTotals {
  calls: number
  usd: number | null
  tokensIn: number | null
  tokensOut: number | null
}
export interface UsageRow {
  provider?: string
  model?: string
  usd?: number | null
  tokensIn?: number | null
  tokensOut?: number | null
  seconds?: number
  how?: string
  ok?: boolean
}
export interface Usage {
  rows: UsageRow[]
  totals: UsageTotals
}
export interface AppInfo {
  version: string
  schema: number
  dataDir: string
  connector: string
  engine: string
  offline: boolean
}
