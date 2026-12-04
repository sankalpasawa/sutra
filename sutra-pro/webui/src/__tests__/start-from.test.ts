import { canContinue, continueRefusal, newRun, retryRun, saveAsRecipe, startFromRun } from '../api/startFrom'

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('startFrom pure helpers', () => {
  it('canContinue only for finished runs', () => {
    expect(canContinue('done')).toBe(true)
    expect(canContinue('done_with_open_items')).toBe(true)
    expect(canContinue('crashed')).toBe(false)
    expect(canContinue('running')).toBe(false)
    expect(canContinue(null)).toBe(false)
  })

  it('continueRefusal gives not_continuable its own sentence', () => {
    expect(continueRefusal('not_continuable', 'whatever')).toMatch(/didn't finish/)
    expect(continueRefusal(undefined, 'the team is busy')).toBe('the team is busy')
    expect(continueRefusal(undefined, '')).toMatch(/did not work/)
  })
})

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

  it('retryRun POSTs /api/tasks/{id}/retry', async () => {
    const f = vi.fn().mockResolvedValue(json(201, task))
    vi.stubGlobal('fetch', f)
    await retryRun('tsk_0a1b2c3d4e5f')
    expect(f).toHaveBeenCalledWith('/api/tasks/tsk_0a1b2c3d4e5f/retry', expect.objectContaining({ method: 'POST', body: undefined }))
  })

  it('saveAsRecipe POSTs /api/projects/{id}/save-as-recipe {}', async () => {
    const f = vi.fn().mockResolvedValue(json(200, { title: 'Café site', body: '...', draft: true }))
    vi.stubGlobal('fetch', f)
    const got = await saveAsRecipe('prj_9f8e7d6c5b4a')
    expect(f).toHaveBeenCalledWith('/api/projects/prj_9f8e7d6c5b4a/save-as-recipe', expect.objectContaining({ method: 'POST', body: '{}' }))
    expect(got.draft).toBe(true)
  })
})
