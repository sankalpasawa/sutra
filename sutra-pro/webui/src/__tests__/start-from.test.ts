import { newRun, startFromRun } from '../api/startFrom'

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('startFrom network calls (WIRED; tests stub fetch)', () => {
  afterEach(() => vi.unstubAllGlobals())
  const task = { id: 'tsk_0a1b2c3d4e5f', dept_id: 'landing', status: 'queued' }

  it('startFromRun POSTs /api/tasks {dept_id, text, follows}', async () => {
    const f = vi.fn().mockResolvedValue(json(201, task))
    vi.stubGlobal('fetch', f)
    const got = await startFromRun('landing', 'tsk_aaaaaaaaaaaa', 'make the hero bolder')
    expect(f).toHaveBeenCalledWith(
      '/api/tasks',
      expect.objectContaining({ method: 'POST', body: '{"dept_id":"landing","text":"make the hero bolder","follows":"tsk_aaaaaaaaaaaa"}' }),
    )
    expect(got).toEqual(task)
  })

  it('newRun POSTs /api/tasks {dept_id, text} with no follows', async () => {
    const f = vi.fn().mockResolvedValue(json(201, task))
    vi.stubGlobal('fetch', f)
    await newRun('landing', 'start fresh')
    expect(f).toHaveBeenCalledWith('/api/tasks', expect.objectContaining({ method: 'POST', body: '{"dept_id":"landing","text":"start fresh"}' }))
  })
})
