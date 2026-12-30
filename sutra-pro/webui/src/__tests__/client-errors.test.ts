import { ApiError, NO_ANSWER, api, whatHappened } from '../api/client'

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

describe('why something could not be read', () => {
  it.each([
    ['a busy database', new ApiError(503, 'Try again in a moment.', 'store_busy'), 'The database is busy. Your work is safe.', '503 store_busy: Try again in a moment.'],
    ['the same in the words of the program', new ApiError(500, 'database is locked', 'internal'), 'The database is busy. Your work is safe.', '500 internal: database is locked'],
    ['a fault of the server', new ApiError(500, "KeyError: 'atom'"), 'Something went wrong in Sutra Pro. Your work is safe.', "500: KeyError: 'atom'"],
    ['a refusal', new ApiError(403, 'This project was deleted.', 'gone'), 'This project was deleted.', '403 gone: This project was deleted.'],
    ['no answer', new TypeError(NO_ANSWER, { cause: new TypeError('Failed to fetch') }), NO_ANSWER, 'TypeError: Failed to fetch'],
    ['an answer the page cannot read', new TypeError("Cannot read properties of null (reading 'rows')"), 'Sutra Pro answered, but this page could not read the answer.', "TypeError: Cannot read properties of null (reading 'rows')"],
  ])('%s', (_what, err, text, detail) => expect(whatHappened(err)).toEqual({ text, detail }))
})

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

  it('says it in plain words, with no method and no path, when the body is not the envelope', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(reply(502, '<html>Bad gateway</html>', 'text/html')))
    const err = await caught(api.get('/api/projects/prj_1'))
    expect(err.message).toBe('Sutra Pro could not do that (fault 502). Try again.')
    expect(err.code).toBeUndefined()

    vi.stubGlobal('fetch', () => Promise.resolve(reply(500, JSON.stringify({ error: { code: 'internal', message: '  ' } }))))
    const blank = await caught(api.del('/api/x'))
    expect(blank.message).toBe('Sutra Pro could not do that (fault 500). Try again.')
    expect(blank.code).toBe('internal')

    vi.stubGlobal('fetch', () => Promise.resolve(reply(404, 'nothing', 'text/plain')))
    expect((await caught(api.get('/api/x'))).message).toBe('It is not there any more.')
  })

  it("reads the engine's own refusal, and names what was wrong with a field", async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(reply(409, JSON.stringify({ ok: false, error: 'the file is not there any more' }))))
    expect((await caught(api.post('/api/x', {}))).message).toBe('the file is not there any more')
    // a code word is no sentence
    vi.stubGlobal('fetch', () => Promise.resolve(reply(400, JSON.stringify({ error: 'dept_required' }))))
    expect((await caught(api.post('/api/x', {}))).message).toBe('Sutra Pro could not do that (fault 400). Try again.')

    const violations = [{ path: 'body.note', code: 'string_too_long', message: 'String should have at most 200 characters' }]
    vi.stubGlobal('fetch', () => Promise.resolve(reply(422, JSON.stringify({ error: { code: 'validation', message: 'The request was refused', details: { violations } } }))))
    const err = await caught(api.post('/api/x', {}))
    expect(err.message).toBe('The request was refused: String should have at most 200 characters')
    expect(err.details).toEqual({ violations })
  })

  it('a write without an answer is not sent again: the server may have taken it', async () => {
    const f = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
    vi.stubGlobal('fetch', f)
    await expect(api.post('/api/x', {})).rejects.toThrow(NO_ANSWER)
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('nobody else asks the server: only the client, and the beat that waits for a silent one', () => {
    const code = import.meta.glob(['../**/*.{ts,tsx}', '!../{__tests__,e2e,test}/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    const asks = Object.keys(code).filter((file) => /^(?!\s*(?:\*|\/[/*])).*\bfetch\(/m.test(code[file]))
    expect(asks.sort()).toEqual(['../api/client.ts', '../api/reach.ts'])
  })

  it('no page writes by hand that the server did not answer: a failed read says what holds', () => {
    const code = import.meta.glob('../{screens,components}/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    expect(Object.keys(code).filter((file) => /<Failed[^>]*(did not answer|still running)/.test(code[file]))).toEqual([])
  })

  it('says that nobody answered in plain words, and lets a read that was given up pass as it is', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    await expect(api.get('/api/x')).rejects.toThrow(new TypeError('Sutra Pro did not answer. Check that it is still open, then try again.'))
    const gone = new DOMException('The user aborted a request.', 'AbortError')
    vi.stubGlobal('fetch', () => Promise.reject(gone))
    await expect(api.get('/api/x')).rejects.toBe(gone)
  })
})
