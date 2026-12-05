import {
  answerApproval,
  answerStepQuestion,
  decidedList,
  deptOf,
  depths,
  fetchProjectAudit,
  fetchProjectMessages,
  fetchProjectSnapshot,
  nodeName,
  pauseProject,
  stopNode,
  stopProject,
  systemCheck,
  systemSkip,
  type AuditRow,
  type ProjectEdge,
} from '../api/project'

/* The api module goes through the shared client, which calls the global fetch — so every read and
 * write is asserted on a stubbed fetch: no server, no model quota. */

interface Call {
  url: string
  method: string
  body: unknown
}
let calls: Call[] = []

beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined })
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) } as Response)
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('project reads hit the exact routes', () => {
  it('GET /api/projects/{id}', async () => {
    await fetchProjectSnapshot('prj_abc123def456')
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/projects/prj_abc123def456' })
  })
  it('GET /api/projects/{id}/audit?after=&limit=', async () => {
    await fetchProjectAudit('prj_abc123def456', 0, 500)
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/projects/prj_abc123def456/audit?after=0&limit=500' })
  })
  it('GET /api/projects/{id}/messages?after=&limit=', async () => {
    await fetchProjectMessages('prj_abc123def456', 3, 100)
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/projects/prj_abc123def456/messages?after=3&limit=100' })
  })
})

describe('project controls post the exact route + body (wired, never live)', () => {
  it('pause / continue', async () => {
    await pauseProject('prj_x12345678901', true)
    expect(calls[0]).toEqual({ url: '/api/projects/prj_x12345678901/pause', method: 'POST', body: { resume: true } })
  })
  it('stop everything', async () => {
    await stopProject('prj_x12345678901')
    expect(calls[0]).toEqual({ url: '/api/projects/prj_x12345678901/stop', method: 'POST', body: {} })
  })
  it('stop one step', async () => {
    await stopNode('nd_000000000003')
    expect(calls[0]).toEqual({ url: '/api/nodes/nd_000000000003/stop', method: 'POST', body: {} })
  })
  it('answer an approval by decision name', async () => {
    await answerApproval('prj_x12345678901', 'ap_0000000000a1', 'allow_project')
    expect(calls[0]).toEqual({
      url: '/api/projects/prj_x12345678901/approvals/ap_0000000000a1',
      method: 'POST',
      body: { decision: 'allow_project' },
    })
  })
  it('check / skip a system permission', async () => {
    await systemCheck('prj_x12345678901', 'automation')
    await systemSkip('prj_x12345678901', 'automation')
    expect(calls[0]).toMatchObject({ url: '/api/projects/prj_x12345678901/system/automation/check', method: 'POST' })
    expect(calls[1]).toMatchObject({ url: '/api/projects/prj_x12345678901/system/automation/skip', method: 'POST' })
  })
  it("answer a step's engine question by its 1-based option", async () => {
    await answerStepQuestion('prj_x12345678901', 42, 2)
    expect(calls[0]).toEqual({
      url: '/api/projects/prj_x12345678901/questions/42/answer',
      method: 'POST',
      body: { option: 2 },
    })
  })
})

describe('pure selectors', () => {
  it('nodeName uses the title, else the role or the ref', () => {
    expect(nodeName({ role: 'worker', title: 'Build the digest', plan_ref: 'a2' })).toBe('Build the digest')
    expect(nodeName({ role: 'reviewer' })).toBe('The reviewer')
    expect(nodeName({ role: 'planner' })).toBe('The planner')
    expect(nodeName({ role: 'worker', plan_ref: 'a3', title: 'a3' })).toBe('Step a3')
    expect(nodeName(undefined)).toBe('A step')
  })

  it('depths places each node one past its deepest predecessor; both edge kinds count', () => {
    const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const edges: ProjectEdge[] = [
      { from: 'a', to: 'b', kind: 'depends_on' },
      { from: 'b', to: 'c', kind: 'conflict' },
    ]
    expect(depths(nodes, edges)).toEqual({ a: 0, b: 1, c: 2 })
  })

  it('depths does not loop on a cycle', () => {
    const edges: ProjectEdge[] = [
      { from: 'a', to: 'b', kind: 'depends_on' },
      { from: 'b', to: 'a', kind: 'depends_on' },
    ]
    expect(() => depths([{ id: 'a' }, { id: 'b' }], edges)).not.toThrow()
  })

  it('decidedList keeps only the rule-answered gate rows, as yes/no + the rule words', () => {
    const audit: AuditRow[] = [
      { seq: 1, at: '2026-11-02T09:00:00Z', action: 'gate.decided', decision: 'allow_once', reason: 'decided_by rule:decide_for_me:tier3: it is a low tier' },
      { seq: 2, at: '2026-11-02T09:01:00Z', action: 'gate.decided', decision: 'deny', reason: 'decided_by owner' },
      { seq: 3, at: '2026-11-02T09:02:00Z', action: 'node.spawned', reason: '' },
    ]
    const out = decidedList(audit)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ decision: 'yes', why: 'it is a low tier' })
  })

  it('deptOf reads the first plan step that names a team', () => {
    expect(deptOf({ caps: { plan: [{ ref: 'a1' }, { ref: 'a2', dept: 'pulse' }] } })).toBe('pulse')
    expect(deptOf({ caps: {} })).toBeUndefined()
  })
})
