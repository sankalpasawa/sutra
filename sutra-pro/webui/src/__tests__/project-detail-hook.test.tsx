import { renderHook, waitFor } from '@testing-library/react'
import { toProjectDetail, useProjectDetail } from '../hooks/useProjectDetail'
import type { ProjectSnapshot } from '../api/project'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { AUDIT, DEPT, MESSAGES, PID, projectPageRoutes, projectSnapshot } from '../test/fixtures/project/wire'

// The one path is the network: the hook starts `loading` and ends `ready`, `missing` (404) or `error`, never a sample.
let net: Harness | undefined
afterEach(() => net?.restore())

describe('useProjectDetail — reads the server', () => {
  it('is loading first, then ready with the project, its audit, its hand-offs and its files', async () => {
    net = routeFetch(projectPageRoutes())
    const { result } = renderHook(() => useProjectDetail(PID))
    expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    if (result.current.state.status !== 'ready') throw new Error('not ready')
    const { snapshot, audit, messages, detail } = result.current.state.data
    expect(snapshot.project.id).toBe(PID)
    expect(audit).toEqual(AUDIT)
    expect(messages).toEqual(MESSAGES)
    expect(detail.name).toBe('Launch notes site')
    expect(detail.deptId).toBe(DEPT)
    await waitFor(() => expect(net!.calls().map((c) => c.url)).toContain(`/api/teams/${DEPT}/files`))
    expect(net.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual(
      [
        `GET /api/projects/${PID}`,
        `GET /api/projects/${PID}/audit?after=0&limit=500`,
        `GET /api/projects/${PID}/messages?after=0&limit=500`,
        `GET /api/teams/${DEPT}/files`,
      ].sort(),
    )
    expect(net.streams()).toEqual(['/api/events'])
    expect(net.unmatched()).toEqual([])
  })

  it('refetches the three reads when the server says the project changed', async () => {
    let reads = 0
    net = routeFetch({ ...projectPageRoutes(), [`GET /api/projects/${PID}`]: () => (reads += 1, projectSnapshot()) })
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(reads).toBe(1)
    net.emit('project.updated', {})
    await waitFor(() => expect(reads).toBe(2))
    net.emit('chat.message', {}) // not an event that changes the page
    net.emit('project.updated', {})
    await waitFor(() => expect(reads).toBe(3))
  })

  it('every state it passes through on the way is `loading` or `ready`: never `missing` or a sample first', async () => {
    net = routeFetch(projectPageRoutes())
    const seen: string[] = []
    const { result } = renderHook(() => {
      const r = useProjectDetail(PID)
      seen.push(r.state.status)
      return r
    })
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(seen[0]).toBe('loading')
    expect(new Set(seen)).toEqual(new Set(['loading', 'ready']))
  })

  it('a 404 on the project is `missing`, never a sample project', async () => {
    net = routeFetch({ ...projectPageRoutes(), [`GET /api/projects/${PID}`]: errorEnvelope(404, 'not_found', 'no such project') })
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state.status).toBe('missing'))
  })

  it('another failure is `error` with the server sentence', async () => {
    net = routeFetch({ ...projectPageRoutes(), [`GET /api/projects/${PID}`]: errorEnvelope(500, 'internal', 'the store is locked') })
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => expect(result.current.state).toEqual({ status: 'error', message: 'the store is locked' }))
  })

  it('no id is `missing` and asks for nothing', async () => {
    net = routeFetch({})
    const { result } = renderHook(() => useProjectDetail(undefined))
    await waitFor(() => expect(result.current.state.status).toBe('missing'))
    expect(net.calls()).toEqual([])
  })

  it('when the file list cannot be read the page still loads, and says why', async () => {
    net = routeFetch({ ...projectPageRoutes(), [`GET /api/teams/${DEPT}/files`]: errorEnvelope(500, 'internal', 'files are locked') })
    const { result } = renderHook(() => useProjectDetail(PID))
    await waitFor(() => {
      if (result.current.state.status !== 'ready') throw new Error('not ready')
      expect(result.current.state.data.filesError).toBe('files are locked')
    })
  })

  it('moving to another project shows loading, never the last project', async () => {
    const other = 'prj_0000000b2c3d'
    net = routeFetch({
      ...projectPageRoutes(),
      [`GET /api/projects/${other}`]: () => new Promise<never>(() => {}),
      [`GET /api/projects/${other}/audit?after=0&limit=500`]: [],
      [`GET /api/projects/${other}/messages?after=0&limit=500`]: [],
    })
    const { result, rerender } = renderHook(({ id }) => useProjectDetail(id), { initialProps: { id: PID } })
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    rerender({ id: other })
    expect(result.current.state.status).toBe('loading')
  })
})

describe('toProjectDetail — the lossy projection for the chat column / Files tab', () => {
  const snapshot: ProjectSnapshot = {
    project: { id: 'prj_inbox000000', title: 'Inbox digest agent', status: 'running', paused: false, budget_usd: 20, caps: { plan: [{ dept: 'pulse' }] } },
    nodes: [
      { id: 'n_plan', project_id: 'prj_inbox000000', role: 'planner', state: 'done' },
      { id: 'n_read', project_id: 'prj_inbox000000', role: 'worker', title: 'Read Gmail', state: 'done' },
      { id: 'n_build', project_id: 'prj_inbox000000', role: 'worker', title: 'Build the digest', state: 'running' },
    ],
    edges: [],
    caps: { plan: [{ dept: 'pulse' }] },
    spend: { calls: 14, usd: 3.25 },
    approvals: [],
    cards: [],
    system_cards: [],
    questions: [],
    request: 'Read my Gmail and send a Slack digest.\n\nOnly the lead gets it.',
    last_message_seq: 1,
  }
  const messages = [
    { seq: 1, kind: 'handoff', from: { node_id: 'n_read' }, to: { node_id: 'n_build' } },
  ]

  it('fills from the snapshot — status, parts, spend, dept, brief, hand-off log — never a sample', () => {
    const d = toProjectDetail(snapshot, messages)
    expect(d.id).toBe('prj_inbox000000')
    expect(d.status).toBe('Building')
    expect(d.partsTotal).toBe(2) // the planner is not a part
    expect(d.partsDone).toBe(1)
    expect(d.spent).toBe(3.25)
    expect(d.budget).toBe(20)
    expect(d.deptId).toBe('pulse')
    // the deck port's fields nothing reads (work, agents, asha, breadcrumb) are gone: the detail is exactly what the page reads
    expect(Object.keys(d).sort()).toEqual(['budget', 'chat', 'deptId', 'doc', 'files', 'id', 'name', 'partsDone', 'partsTotal', 'spent', 'status', 'type'])
    // the request viewer reads exactly these: no `check` pill (nothing ever set one), and no `statusTone` on the detail
    expect(Object.keys(d.doc).sort()).toEqual(['byline', 'id', 'sections', 'title', 'version'])
    expect(d.files).toEqual([])
    expect(d.doc.sections[0].body).toEqual(['Read my Gmail and send a Slack digest.', 'Only the lead gets it.'])
    expect(d.chat.log[0].text).toBe('Read Gmail handed its work to Build the digest')
  })

  it('shows Paused over the stored status', () => {
    const d = toProjectDetail({ ...snapshot, project: { ...snapshot.project, paused: true } }, [])
    expect(d.status).toBe('Paused')
  })
})
