import { afterEach, describe, expect, it, vi } from 'vitest'
import { addRule, fetchRules, mapRules, putRules, removeRule } from '../api/teamRules'
import { teamRulesFixture } from '../test/fixtures/org/rules'

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('team rules', () => {
  let calls: Array<{ method: string; path: string; body: unknown }> = []
  const serve = (): void => {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', path: String(url).split('?')[0], body: init.body ? JSON.parse(String(init.body)) : undefined })
      return Promise.resolve(json(200, teamRulesFixture('web')))
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  it('maps the wire into a view with a fullness flag', () => {
    const v = mapRules(teamRulesFixture('web'))
    expect(v.rules).toHaveLength(2)
    expect(v.pack?.name).toBe('Money movement')
    expect(v.full).toBe(false)
  })
  it('GET /api/departments/{id}/rules', async () => {
    serve()
    await fetchRules('web')
    expect(calls).toEqual([{ method: 'GET', path: '/api/departments/web/rules', body: undefined }])
  })
  it('rejects an id that is not an id, with no request', async () => {
    serve()
    await expect(fetchRules('bad id!')).rejects.toMatchObject({ status: 404 })
    expect(calls).toEqual([])
  })
  it('PUT sends the whole list + rev', async () => {
    serve()
    await putRules('web', [{ tag: 'custom', text: 'Keep it short.' }], 'rev9')
    expect(calls).toEqual([{ method: 'PUT', path: '/api/departments/web/rules', body: { rules: [{ tag: 'custom', text: 'Keep it short.' }], rev: 'rev9' } }])
  })
  it('addRule appends a line, removeRule drops one — both re-save with the current rev', async () => {
    serve()
    const current = mapRules(teamRulesFixture('web'))
    await addRule(current, '  Always ship on Fridays  ')
    expect(calls[0].body).toEqual({ rules: [...current.rules, { tag: 'custom', text: 'Always ship on Fridays' }], rev: current.rev })
    serve()
    await removeRule(current, 0)
    expect((calls[0].body as { rules: unknown[] }).rules).toEqual([current.rules[1]])
  })
})
