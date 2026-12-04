import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import {
  appearanceErrorWords,
  applyAvatarStyle,
  asAvatarStyle,
  fetchAppearance,
  mapAppearance,
  saveAppearance,
} from '../api/appearance'

function stubFetch(answer: (url: string, init?: RequestInit) => { status?: number; body?: unknown }) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const { status = 200, body = null } = answer(url, init)
    return { ok: status >= 200 && status < 300, status, json: async () => body }
  })
  vi.stubGlobal('fetch', f)
  return f
}

describe('asAvatarStyle / mapAppearance', () => {
  it('keeps the two known styles and reads anything else as classic', () => {
    expect(asAvatarStyle('illustrated')).toBe('illustrated')
    expect(asAvatarStyle('classic')).toBe('classic')
    expect(asAvatarStyle('neon')).toBe('classic')
    expect(mapAppearance({ version: 1, avatars: 'illustrated' })).toBe('illustrated')
    expect(mapAppearance(null)).toBe('classic')
  })
})

describe('applyAvatarStyle', () => {
  it('puts the style on <html data-avatars>, where the avatar CSS reads it', () => {
    applyAvatarStyle('illustrated')
    expect(document.documentElement.dataset.avatars).toBe('illustrated')
    applyAvatarStyle('neon' as never)
    expect(document.documentElement.dataset.avatars).toBe('classic')
  })
})

describe('fetchAppearance / saveAppearance', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads GET /api/appearance (no token) and maps the style', async () => {
    const f = stubFetch(() => ({ body: { version: 1, avatars: 'illustrated' } }))
    expect(await fetchAppearance()).toBe('illustrated')
    expect(f.mock.calls[0][0]).toBe('/api/appearance')
  })

  it('writes PUT /api/appearance {avatars} with the token and keeps what the server returned', async () => {
    const f = stubFetch(() => ({ body: { version: 1, avatars: 'illustrated' } }))
    expect(await saveAppearance('illustrated')).toBe('illustrated')
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/api/appearance')
    expect(init?.method).toBe('PUT')
    expect(init?.body).toBe('{"avatars":"illustrated"}')
    expect(new Headers(init?.headers).get('X-Sutra-Token')).toBeTruthy()
  })
})

describe('appearanceErrorWords', () => {
  it('says the right thing for a 401, any other refusal, and no answer', () => {
    expect(appearanceErrorWords(new ApiError(401, 'x'))).toMatch(/Reload it/)
    expect(appearanceErrorWords(new ApiError(422, 'x'))).toMatch(/did not keep/)
    expect(appearanceErrorWords(new TypeError('x'))).toMatch(/could not be reached/)
  })
})
