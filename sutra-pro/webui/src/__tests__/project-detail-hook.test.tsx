import { renderHook } from '@testing-library/react'
import { toProjectDetail, useProjectDetail } from '../hooks/useProjectDetail'
import type { ProjectSnapshot } from '../api/project'

/* No config mock here, so LIVE is false (the dev boot token): the hook returns the mock snapshot
 * SYNCHRONOUSLY, and the pure mapper is exercised directly. The served (LIVE) path is covered by
 * project-work.test.tsx. */

describe('useProjectDetail — mock mode (vite dev / tests)', () => {
  it('returns a ready, fully-shaped project synchronously, with no network', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { result } = renderHook(() => useProjectDetail('prj_0000000a1b2c'))
    expect(result.current.state.status).toBe('ready')
    if (result.current.state.status !== 'ready') throw new Error('not ready')
    const { snapshot, audit, messages, detail } = result.current.state.data
    expect(snapshot.project.id).toBe('prj_0000000a1b2c')
    expect(snapshot.nodes.length).toBeGreaterThan(0)
    expect(audit.length).toBeGreaterThan(0)
    expect(messages.length).toBeGreaterThan(0)
    expect(detail.name).toBe('Inbox digest agent')
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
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
    expect(d.agents).toEqual([])
    expect(d.files).toEqual([])
    expect(d.doc.sections[0].body).toEqual(['Read my Gmail and send a Slack digest.', 'Only the lead gets it.'])
    expect(d.chat.log[0].text).toBe('Read Gmail handed its work to Build the digest')
  })

  it('shows Paused over the stored status', () => {
    const d = toProjectDetail({ ...snapshot, project: { ...snapshot.project, paused: true } }, [])
    expect(d.status).toBe('Paused')
    expect(d.statusTone).toBe('waiting')
  })
})
