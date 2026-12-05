import { answerDecision, mapProjectSnapshot } from '../api/live'
import type { LiveNodeMessage, LiveProjectSnapshot } from '../api/live'

/** A realistic GET /api/projects/{id} snapshot, shaped like ProjectsService.snapshot()
 *  (sutra_app/orchestrator/projects.py) and NodeOut / ProjectOut (models.py). */
const snapshot: LiveProjectSnapshot = {
  project: { id: 'prj_inbox', title: 'Inbox digest agent', status: 'running', paused: false, budget_usd: 20 },
  nodes: [
    { id: 'n_plan', role: 'planner', state: 'done' },
    { id: 'n_research', role: 'worker', title: 'Research Gmail read-only access', state: 'done' },
    { id: 'n_build', role: 'worker', title: 'Build the digest', state: 'running' },
    { id: 'n_slack', role: 'worker', title: 'Send it on Slack', state: 'queued' },
    { id: 'n_old', role: 'worker', title: 'First attempt at sorting', state: 'failed', failure_reason: 'test failed twice' },
    { id: 'n_audit', role: 'reviewer', title: 'Check against the brief', state: 'planned' },
  ],
  spend: { calls: 14, usd: 3.25 },
  approvals: [],
  questions: [{ message_id: 42, text: 'Keep working on the digest, or take it as it is?', options: ['Keep working', 'Take it as it is'] }],
  request: 'Build an agent that reads my Gmail and sends me a short Slack digest.\n\nOnly the lead gets it.',
}

const messages: LiveNodeMessage[] = [
  { seq: 1, kind: 'handoff', from: { node_id: 'n_research' }, to: { node_id: 'n_build' } },
  { seq: 2, kind: 'verdict', from: { node_id: 'n_audit' }, to: { node_id: 'n_build' } },
]

describe('mapProjectSnapshot', () => {
  const d = mapProjectSnapshot(snapshot, messages)

  it('fills the header from the project row and the ledger, not from a sample', () => {
    expect(d.id).toBe('prj_inbox')
    expect(d.name).toBe('Inbox digest agent')
    expect(d.status).toBe('Building')
    expect(d.statusTone).toBe('building')
    expect(d.partsTotal).toBe(5) // the planner is not a part
    expect(d.partsDone).toBe(1)
    expect(d.spent).toBe(3.25)
    expect(d.budget).toBe(20)
  })

  it('turns steps into numbered work atoms: builders first, then checkers', () => {
    expect(d.work.map((p) => p.label)).toEqual(['Build', 'Check'])
    const [build, check] = d.work
    expect(build.atoms.map((a) => [a.n, a.state])).toEqual([
      ['01', 'done'],
      ['02', 'working'],
      ['03', 'todo'],
      ['04', 'todo'],
    ])
    expect(build.atoms[3].title).toBe('First attempt at sorting (failed: test failed twice)')
    expect(check.atoms[0]).toMatchObject({ n: '05', worker: 'Audit', state: 'todo' })
  })

  it("shows the owner's request as the brief and the hand-offs as the log", () => {
    expect(d.doc.title).toBe('Your request')
    expect(d.doc.sections[0].body).toEqual([
      'Build an agent that reads my Gmail and sends me a short Slack digest.',
      'Only the lead gets it.',
    ])
    expect(d.chat.messages[0]).toMatchObject({ role: 'user' })
    expect(d.chat.log.map((l) => l.text)).toEqual([
      'Research Gmail read-only access handed its work to Build the digest',
      'Check against the brief checked the work',
    ])
  })

  it('invents nothing: no sample agents or files', () => {
    expect(d.agents).toEqual([])
    expect(d.files).toEqual([])
  })

  it("puts a step's open question on the decision card, answerable at its message id", () => {
    expect(d.asha?.decision?.title).toBe('Keep working on the digest, or take it as it is?')
    expect(d.asha?.decision?.options.map((o) => o.title)).toEqual(['Keep working', 'Take it as it is'])
    expect(d.asha?.decision?.answer).toEqual({ kind: 'question', projectId: 'prj_inbox', id: '42' })
  })

  it('falls back to an open approval, and shows Paused over the stored status', () => {
    const a = mapProjectSnapshot({
      ...snapshot,
      project: { ...snapshot.project, paused: true },
      questions: [],
      approvals: [{ id: 'apv_1', status: 'open', request: { what: 'read files in ~/Mail' } }],
    })
    expect(a.status).toBe('Paused')
    expect(a.statusTone).toBe('waiting')
    expect(a.asha?.decision?.options.map((o) => o.title)).toEqual(['Allow once', 'Allow for this project', 'Deny'])
    expect(a.asha?.decision?.answer).toEqual({ kind: 'approval', projectId: 'prj_inbox', id: 'apv_1' })
  })

  it('has no decision card when nothing waits on the owner, and handles a bare new project', () => {
    expect(mapProjectSnapshot({ ...snapshot, questions: [], approvals: [] }).asha).toBeUndefined()
    const fresh = mapProjectSnapshot({ project: { id: 'prj_new', status: 'planning' } })
    expect(fresh).toMatchObject({ name: 'Untitled project', status: 'Planning', partsTotal: 0, spent: 0, budget: 0, work: [] })
    expect(fresh.doc.sections).toEqual([])
  })
})

describe('answerDecision', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubFetch() {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it("posts a step question's 1-based option to its answer route", async () => {
    const f = stubFetch()
    await answerDecision({ kind: 'question', projectId: 'prj_inbox', id: '42' }, 1)
    expect(f).toHaveBeenCalledWith(
      '/api/projects/prj_inbox/questions/42/answer',
      expect.objectContaining({ method: 'POST', body: '{"option":2}' }),
    )
  })

  it('posts an approval decision by name', async () => {
    const f = stubFetch()
    await answerDecision({ kind: 'approval', projectId: 'prj_inbox', id: 'apv_1' }, 2)
    expect(f).toHaveBeenCalledWith(
      '/api/projects/prj_inbox/approvals/apv_1',
      expect.objectContaining({ method: 'POST', body: '{"decision":"deny"}' }),
    )
  })
})
