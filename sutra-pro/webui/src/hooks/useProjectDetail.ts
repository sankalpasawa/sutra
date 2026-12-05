import { useCallback, useEffect, useRef, useState } from 'react'
import type { AtomState, ChatThread, ProjectDetail, ProjectFile, StatusTone } from '../api/types'
import { ApiError } from '../api/client'
import { subscribeEvents } from '../api/events'
import { fetchFiles } from '../api/projectContext'
import { toProjectFiles } from '../screens/project/projectFiles'
import {
  deptOf,
  fetchProjectAudit,
  fetchProjectMessages,
  fetchProjectSnapshot,
  nodeName,
  type AuditRow,
  type NodeMessage,
  type ProjectSnapshot,
} from '../api/project'
import { textOf } from '../screens/project/projectText'

export interface ProjectData {
  snapshot: ProjectSnapshot
  audit: AuditRow[]
  messages: NodeMessage[]
  /** A lossy projection kept for the components that still read ProjectDetail / ChatThread
   *  (GeneralView, the chat column). The rich views read `snapshot` / `audit` / `messages`. */
  detail: ProjectDetail
  /** Why the project's file list could not be read, when it could not — so the Files
   *  tab says so instead of showing an empty tree as if the project had no files. */
  filesError: string | null
}

export type ProjectDetailState =
  | { status: 'loading' }
  | { status: 'ready'; data: ProjectData }
  | { status: 'missing' }
  | { status: 'error'; message: string }

export interface UseProjectDetail {
  state: ProjectDetailState
  /** Re-read the snapshot, audit and messages now (after a control write). */
  reload: () => void
}

/** Events that change what the project page shows (project_page.js EVENTS). */
const REFRESH_ON = new Set([
  'project.created',
  'project.updated',
  'project.message',
  'node.updated',
  'task.updated',
  'server.hello',
  'server.resync',
])
const COALESCE_MS = 400
const SLOW_MS = 20000
/** The most rows the server gives in one read of /audit or /messages (nodes_store.py clamps `limit` to 500). */
export const READ_PAGE = 500
const TERMINAL = new Set(['done', 'done_with_open_items', 'stopped', 'failed'])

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
const stepState = (state: string): AtomState => (state === 'done' ? 'done' : STEP_WORKING.has(state) ? 'working' : 'todo')

function handoffLine(m: NodeMessage, names: Map<string, string>): string {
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
    default: {
      const said = textOf(m.body)
      return said ? `${from}: ${said}` : `${from}: ${m.kind ?? 'update'}`
    }
  }
}

/** The lossy ProjectDetail the compat components still read — faithful to the snapshot, never a
 *  sample: no invented agents, the request as the brief, the hand-offs as the chat log, and the
 *  project's REAL files (GET /api/teams/{dept}/files — project_context.py:123) when they have been
 *  read; without them the Files tab's tree is empty, as a project with no file is. */
export function toProjectDetail(
  snapshot: ProjectSnapshot,
  messages: NodeMessage[],
  files: ProjectFile[] = [],
): ProjectDetail {
  const p = snapshot.project
  const [status, statusTone]: [string, StatusTone] = p.paused
    ? ['Paused', 'waiting']
    : (PROJECT_STATUS[p.status] ?? [p.status.replace(/_/g, ' '), 'building'])
  const steps = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  const names = new Map(steps.map((n, i) => [n.id, nodeName(n) || `Step ${i + 1}`] as [string, string]))
  const request = (snapshot.request ?? '').trim()
  const name = p.title?.trim() || 'Untitled project'
  return {
    id: p.id,
    deptId: deptOf(snapshot),
    name,
    breadcrumb: name,
    type: 'agent',
    status,
    statusTone,
    partsDone: steps.filter((n) => n.state === 'done').length,
    partsTotal: steps.length,
    spent: Number(snapshot.spend?.usd ?? 0),
    budget: Number(p.budget_usd ?? 0),
    agents: [],
    files,
    doc: {
      id: 'request',
      title: 'Your request',
      version: '',
      byline: 'What you asked for — the team works from this.',
      sections: request
        ? [{ heading: 'The brief', body: request.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean) }]
        : [],
    },
    work: [
      {
        label: 'Build',
        atoms: steps
          .filter((n) => n.role !== 'reviewer')
          .map((n, i) => ({
            n: String(i + 1).padStart(2, '0'),
            title: nodeName(n),
            worker: 'Builder',
            state: stepState(n.state),
          })),
      },
    ].filter((ph) => ph.atoms.length > 0),
    chat: buildThread(request, messages, names),
  }
}

function buildThread(request: string, messages: NodeMessage[], names: Map<string, string>): ChatThread {
  return {
    who: 'Identity',
    blurb: 'Keeps the team on your brief',
    messages: request ? [{ id: 'request', role: 'user', text: request }] : [],
    log: messages.slice(-12).map((m) => ({ id: `seq-${m.seq}`, text: handoffLine(m, names) })),
  }
}

/** Every row of a list that grows by `seq`, read from where `have` stops: the server returns the LOWEST rows
 *  above `after`, so one read of 500 loses the newest of a longer list. It reads `after=<last seq>` until a read
 *  comes back short. A read that fails keeps the rows got so far (the next refresh goes on from there). */
async function readRest<T extends { seq: number }>(
  have: T[],
  read: (after: number, limit: number) => Promise<T[]>,
): Promise<T[]> {
  let rows = have
  for (;;) {
    const after = rows.length > 0 ? rows[rows.length - 1].seq : 0
    let got: T[]
    try {
      got = await read(after, READ_PAGE)
    } catch {
      return rows
    }
    if (!Array.isArray(got) || got.length === 0 || got[got.length - 1].seq <= after) return rows
    rows = rows.concat(got)
    if (got.length < READ_PAGE) return rows
  }
}

function build(
  snapshot: ProjectSnapshot,
  audit: AuditRow[],
  messages: NodeMessage[],
  files: ProjectFile[] = [],
  filesError: string | null = null,
): ProjectData {
  return { snapshot, audit, messages, detail: toProjectDetail(snapshot, messages, files), filesError }
}

/** One project's page: reads GET /api/projects/{id} + /audit + /messages (every row, 500 at a time;
 *  a refresh reads only the rows after the last one it has) and refetches, coalesced, on the SSE
 *  invalidation events; a project that does not exist (404) is 'missing', never a sample. Loading first, then the data, or an honest missing / error state. */
export function useProjectDetail(id: string | undefined): UseProjectDetail {
  const [state, setState] = useState<ProjectDetailState>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const terminalRef = useRef(false)
  // the files last read, so a refetch does not blank the tree, and why the last read failed.
  // `filesOf` is the project they belong to: another project never shows them.
  const filesRef = useRef<ProjectFile[]>([])
  const filesErrorRef = useRef<string | null>(null)
  const filesOfRef = useRef<string | undefined>(undefined)
  // the audit rows and messages read so far (both only ever grow), so a refresh reads only what is new
  const auditRef = useRef<AuditRow[]>([])
  const messagesRef = useRef<NodeMessage[]>([])

  useEffect(() => {
    if (!id) {
      setState({ status: 'missing' })
      return
    }
    if (filesOfRef.current !== id) {
      filesRef.current = []
      filesErrorRef.current = null
      filesOfRef.current = id
      auditRef.current = []
      messagesRef.current = []
      // another project: never show the last one's page while this one loads
      setState({ status: 'loading' })
    }
    let alive = true
    let coalesce: ReturnType<typeof setTimeout> | null = null

    const load = (): void => {
      Promise.all([
        fetchProjectSnapshot(id),
        readRest(auditRef.current, (after, limit) => fetchProjectAudit(id, after, limit)),
        readRest(messagesRef.current, (after, limit) => fetchProjectMessages(id, after, limit)),
      ])
        .then(([snapshot, readAudit, readMessages]) => {
          if (!alive) return
          terminalRef.current = TERMINAL.has(snapshot.project.status) && !snapshot.project.paused
          // two reads in flight read from the same start: the longer one holds the other's rows
          if (readAudit.length > auditRef.current.length) auditRef.current = readAudit
          if (readMessages.length > messagesRef.current.length) messagesRef.current = readMessages
          const rows = auditRef.current
          const log = messagesRef.current
          // the page is shown at once, with the files already known (none, the first time)
          setState({ status: 'ready', data: build(snapshot, rows, log, filesRef.current, filesErrorRef.current) })
          // then the project's own files, for the Files tab's tree: the dept is the team the
          // plan's first step runs in (deptOf → caps.plan[*].dept); without one there is no
          // team route to read, so the tree stays empty.
          const dept = deptOf(snapshot)
          if (!dept) {
            filesRef.current = []
            filesErrorRef.current = null
            setState({ status: 'ready', data: build(snapshot, rows, log, [], null) })
            return
          }
          fetchFiles(dept)
            .then((view) => {
              if (!alive) return
              filesRef.current = toProjectFiles(view.files)
              filesErrorRef.current = null
              setState({ status: 'ready', data: build(snapshot, rows, log, filesRef.current, null) })
            })
            .catch((err: unknown) => {
              if (!alive) return
              // the page keeps the last files it had; a first failure says so on the Files tab
              filesErrorRef.current = err instanceof Error ? err.message : 'The file list could not be read.'
              setState({ status: 'ready', data: build(snapshot, rows, log, filesRef.current, filesErrorRef.current) })
            })
        })
        .catch((err: unknown) => {
          if (!alive) return
          if (err instanceof ApiError && err.status === 404) {
            setState({ status: 'missing' })
            return
          }
          // a failed refresh keeps what is shown; only a first load turns into an error
          setState((prev) =>
            prev.status === 'ready'
              ? prev
              : { status: 'error', message: err instanceof Error ? err.message : 'Could not load this project' },
          )
        })
    }

    const invalidate = (): void => {
      if (coalesce !== null) return
      coalesce = setTimeout(() => {
        coalesce = null
        load()
      }, COALESCE_MS)
    }

    load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFRESH_ON.has(e.type)) invalidate()
    }, ['project', 'node', 'task'])
    // a slow safety refetch while the project is not finished, covering any missed event
    const slow = setInterval(() => {
      if (!terminalRef.current) load()
    }, SLOW_MS)

    return () => {
      alive = false
      if (coalesce !== null) clearTimeout(coalesce)
      clearInterval(slow)
      unsubscribe()
    }
  }, [id, tick])

  return { state, reload }
}
