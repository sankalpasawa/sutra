import { bootServed, errorEnvelope, jsonResponse, routeFetch, type Harness } from '../test/liveHarness'

/** Self-tests of the live fetch harness every later test is written against. */

let h: Harness | null = null
let unboot: (() => void) | null = null

afterEach(() => {
  h?.restore()
  h = null
  unboot?.()
  unboot = null
  vi.doUnmock('../api/config')
  vi.resetModules()
})

describe('routeFetch: exact method + URL matching', () => {
  it('serves the exact key and nothing else: a longer or shorter query is a different URL', async () => {
    h = routeFetch({
      'GET /api/vault/tree': { nodes: ['a'] },
      'GET /api/vault/search?q=pulse&limit=5': { hits: [] },
    })
    const ok = await fetch('/api/vault/tree')
    expect(await ok.json()).toEqual({ nodes: ['a'] })
    await expect(fetch('/api/vault/tree?x=1')).rejects.toThrow('GET /api/vault/tree?x=1')
    await expect(fetch('/api/vault/search?q=pulse')).rejects.toThrow('GET /api/vault/search?q=pulse')
    await expect(fetch('/api/vault/search?q=pulse&limit=5&extra=1')).rejects.toThrow('GET /api/vault/search?q=pulse&limit=5&extra=1')
    expect(await (await fetch('/api/vault/search?q=pulse&limit=5')).json()).toEqual({ hits: [] })
  })

  it('matches the method too: the same URL under another verb is unmatched', async () => {
    h = routeFetch({ 'GET /api/sections': [] })
    await expect(fetch('/api/sections', { method: 'POST', body: '{}' })).rejects.toThrow('POST /api/sections')
  })

  it('an unmatched route throws, names the URL and the nearest keys, and is kept in unmatched()', async () => {
    h = routeFetch({ 'GET /api/vault/tree': {}, 'GET /api/vault/note': {}, 'POST /api/sections': {} })
    const err = await fetch('/api/vault/graph').catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    const message = (err as Error).message
    expect(message).toContain('GET /api/vault/graph')
    expect(message).toContain('GET /api/vault/tree')
    expect(message).toContain('GET /api/vault/note')
    expect(h.unmatched()).toEqual(['GET /api/vault/graph'])
  })

  it('a function entry gets the method, URL and body, and may answer with a Response', async () => {
    h = routeFetch({
      'POST /api/sections': (init) => jsonResponse({ echoed: init.url, method: init.method, body: JSON.parse(String(init.body)) }, 201),
      'GET /api/gone': () => errorEnvelope(404, 'not_found', 'No such thing'),
    })
    const made = await fetch('/api/sections', { method: 'POST', body: JSON.stringify({ name: 'Ops' }) })
    expect(made.status).toBe(201)
    expect(await made.json()).toEqual({ echoed: '/api/sections', method: 'POST', body: { name: 'Ops' } })
    const gone = await fetch('/api/gone')
    expect(gone.status).toBe(404)
  })
})

describe('routeFetch: recording', () => {
  it('calls() records method, the final URL with its query, and the parsed body, in order', async () => {
    h = routeFetch({ 'GET /api/a?x=1': {}, 'PATCH /api/b': {}, 'DELETE /api/c': null })
    await fetch('/api/a?x=1')
    await fetch('/api/b', { method: 'patch', body: JSON.stringify({ k: [1, 2] }) })
    await fetch('/api/c', { method: 'DELETE' })
    expect(h.calls()).toEqual([
      { method: 'GET', url: '/api/a?x=1' },
      { method: 'PATCH', url: '/api/b', body: { k: [1, 2] } },
      { method: 'DELETE', url: '/api/c' },
    ])
  })

  it('records an unmatched call too, so a swallowed failure is still visible', async () => {
    h = routeFetch({})
    await fetch('/api/nope').catch(() => undefined)
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/nope' }])
  })

  it('restore() puts the real fetch back and removes an EventSource stand-in it added', () => {
    const g = globalThis as { EventSource?: unknown }
    const before = globalThis.fetch
    const prevES = g.EventSource
    delete g.EventSource // the environment has none (as in jsdom): restore must leave it that way
    try {
      h = routeFetch({})
      expect(globalThis.fetch).not.toBe(before)
      expect(typeof g.EventSource).toBe('function')
      h.restore()
      h = null
      expect(globalThis.fetch).toBe(before)
      expect(g.EventSource).toBeUndefined()
    } finally {
      if (prevES !== undefined) g.EventSource = prevES
    }
  })

  it('restore() hands back an EventSource that was already there', () => {
    const g = globalThis as { EventSource?: unknown }
    const prevES = g.EventSource
    const original = class {}
    g.EventSource = original
    try {
      h = routeFetch({})
      expect(g.EventSource).not.toBe(original)
      h.restore()
      h = null
      expect(g.EventSource).toBe(original)
    } finally {
      if (prevES === undefined) delete g.EventSource
      else g.EventSource = prevES
    }
  })

  it('reduces an absolute same-origin URL (string or URL object) to its path + query; a foreign origin stays whole', async () => {
    h = routeFetch({
      'GET /api/x?y=1': { same: true },
      'GET https://example.com/api/x?y=1': { same: false },
    })
    expect(await (await fetch(`${window.location.origin}/api/x?y=1`)).json()).toEqual({ same: true })
    expect(await (await fetch(new URL('/api/x?y=1', window.location.origin))).json()).toEqual({ same: true })
    expect(await (await fetch('https://example.com/api/x?y=1')).json()).toEqual({ same: false })
    expect(h.calls().map((c) => c.url)).toEqual(['/api/x?y=1', '/api/x?y=1', 'https://example.com/api/x?y=1'])
  })
})

describe('errorEnvelope and jsonResponse', () => {
  it('errorEnvelope is the envelope the real client turns into an ApiError', async () => {
    unboot = bootServed()
    h = routeFetch({ 'GET /api/boom': () => errorEnvelope(409, 'conflict', 'Already there') })
    vi.resetModules()
    const { api, ApiError } = await import('../api/client')
    const err = await api.get('/api/boom').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as InstanceType<typeof ApiError>).status).toBe(409)
    expect((err as InstanceType<typeof ApiError>).code).toBe('conflict')
    expect((err as Error).message).toBe('Already there')
  })

  it('jsonResponse carries the status and a JSON content type; 204 has no body', async () => {
    const r = jsonResponse({ a: 1 }, 202)
    expect(r.status).toBe(202)
    expect(r.headers.get('Content-Type')).toBe('application/json')
    expect(await r.json()).toEqual({ a: 1 })
    expect(jsonResponse(undefined, 204).body).toBeNull()
  })
})

describe('bootServed: the app as served', () => {
  it('makes LIVE true in a fresh module graph with no vi.mock, and the real client sends the boot token', async () => {
    unboot = bootServed()
    vi.resetModules()
    const config = await import('../api/config')
    expect(config.LIVE).toBe(true)
    expect(config.BOOT).toMatchObject({ page: 'webui', token: 'test-token', version: '0.0.0-test' })

    let sent: string | null = null
    h = routeFetch({
      'GET /api/ping': (init) => {
        sent = new Headers(init.headers).get('X-Sutra-Token')
        return { ok: true }
      },
    })
    const { api } = await import('../api/client')
    expect(await api.get('/api/ping')).toEqual({ ok: true })
    expect(sent).toBe('test-token')
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/ping' }])
  })

  it('takes overrides, and without it the same graph is NOT live (so the check above can fail)', async () => {
    unboot = bootServed({ token: 'other-token', version: '9.9.9' })
    vi.resetModules()
    expect((await import('../api/config')).BOOT).toMatchObject({ token: 'other-token', version: '9.9.9' })
    unboot()
    unboot = null
    vi.resetModules()
    expect((await import('../api/config')).LIVE).toBe(false)
  })

  it('bootServed twice leaves one boot block, and the returned function removes it', () => {
    bootServed({ token: 'first-token' })
    unboot = bootServed({ token: 'second-token' })
    expect(document.querySelectorAll('#sutra-boot')).toHaveLength(1)
    expect(document.getElementById('sutra-boot')!.textContent).toContain('second-token')
    unboot()
    unboot = null
    expect(document.getElementById('sutra-boot')).toBeNull()
  })
})

describe('liveConfig: the interim module mock', () => {
  it('forces LIVE true on the real config (its other exports stay real)', async () => {
    vi.doMock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())
    vi.resetModules()
    const config = await import('../api/config')
    expect(config.LIVE).toBe(true)
    expect(config.EVENT_TYPES).toContain('chat.message')
  })
})

describe('routeFetch: the inert EventSource', () => {
  it('records its URL, delivers emit() to the subscriber, and stops after unsubscribe', async () => {
    unboot = bootServed()
    h = routeFetch({})
    vi.resetModules()
    const { subscribeEvents } = await import('../api/events')
    const seen: { type: string; data: unknown }[] = []
    const off = subscribeEvents((e) => seen.push({ type: e.type, data: e.data }), ['chat', 'project'])
    expect(h.streams()).toEqual(['/api/events?topics=chat%2Cproject'])

    h.emit('chat.message', { id: 7 })
    h.emit('not.a.known.type', { id: 8 })
    expect(seen).toEqual([{ type: 'chat.message', data: { id: 7 } }])

    off()
    h.emit('chat.message', { id: 9 })
    expect(seen).toHaveLength(1)
  })

  it('a closed stream receives nothing even if its listeners were never removed', () => {
    h = routeFetch({})
    const es = new EventSource('/api/events')
    const got: string[] = []
    es.addEventListener('chat.message', (e) => got.push((e as MessageEvent).data as string))
    h.emit('chat.message', { n: 1 })
    es.close()
    h.emit('chat.message', { n: 2 })
    expect(got).toEqual(['{"n":1}'])
    expect(h.streams()).toEqual(['/api/events'])
  })

  it('does not open a stream when the app is not live', async () => {
    h = routeFetch({})
    vi.resetModules()
    const { subscribeEvents } = await import('../api/events')
    subscribeEvents(() => undefined)
    expect(h.streams()).toEqual([])
  })
})
