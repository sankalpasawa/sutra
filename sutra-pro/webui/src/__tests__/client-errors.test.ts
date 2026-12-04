import { ApiError, api } from '../api/client'

const reply = (status: number, body: string, type = 'application/json'): Response =>
  new Response(body, { status, headers: { 'Content-Type': type } })

async function caught(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p
  } catch (err) {
    if (err instanceof ApiError) return err
    throw err
  }
  throw new Error('the call did not fail')
}

describe('api client errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("carries the server's own words, code and details from the error envelope", async () => {
    const body = { error: { code: 'name_taken', message: 'A project called Pulse already exists', details: { field: 'name' } } }
    vi.stubGlobal('fetch', () => Promise.resolve(reply(409, JSON.stringify(body))))
    const err = await caught(api.post('/api/teams', { name: 'Pulse' }))
    expect(err.status).toBe(409)
    expect(err.message).toBe('A project called Pulse already exists')
    expect(err.code).toBe('name_taken')
    expect(err.details).toEqual({ field: 'name' })
  })

  it('falls back to the method, path and status when the body is not the envelope', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(reply(502, '<html>Bad gateway</html>', 'text/html')))
    const err = await caught(api.get('/api/projects/prj_1'))
    expect(err.message).toBe('GET /api/projects/prj_1 -> 502')
    expect(err.code).toBeUndefined()

    vi.stubGlobal('fetch', () => Promise.resolve(reply(500, JSON.stringify({ error: { code: 'internal', message: '  ' } }))))
    const blank = await caught(api.del('/api/x'))
    expect(blank.message).toBe('DELETE /api/x -> 500')
    expect(blank.code).toBe('internal')
  })
})
