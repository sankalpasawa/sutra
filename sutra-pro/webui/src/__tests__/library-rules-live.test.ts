import { renderHook, waitFor } from '@testing-library/react'
// As the served app: LIVE on, so the hook reads the real routes (fetch is stubbed here).
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

import { ApiError } from '../api/client'
import {
  addRuleBody,
  currentFromError,
  errorWords,
  fetchPacks,
  fetchTeamRules,
  fetchTeams,
  mapPacks,
  mapTeamRules,
  mapTeams,
  packBody,
  removeRuleBody,
  saveTeamRules,
} from '../api/library'
import { useRules } from '../hooks/useRules'

/** GET /api/departments/{id}/rules, shaped like TeamRulesOut (standing_rules.py:79). */
const RULES = {
  dept_id: 'web',
  rules: [
    { tag: 'always', text: 'Keep the brand voice.' },
    { tag: 'ask', text: 'Ask before emailing a client.' },
    { tag: 'bogus', text: 'dropped: unknown tag' },
  ],
  pack: { id: 'money-movement', name: 'Money movement', use_case: 'Teams that move money.', fits: 'Payments.', lines: [{ function: 'audit', tag: 'always', text: 'Record every transfer.' }] },
  declined: ['product-build'],
  rev: 'rev123',
  max_rules: 20,
  max_chars: 300,
}

describe('mapTeams / mapPacks / mapTeamRules', () => {
  it('maps teams to id + display name, dropping a row with no id', () => {
    expect(mapTeams([{ id: 'web', name: 'Web' }, { name: 'no id' }, { id: 'ops', name: '' }])).toEqual([
      { id: 'web', name: 'Web' },
      { id: 'ops', name: 'ops' },
    ])
  })

  it('reads rules, dropping an unknown tag, and keeps the rev and the pick', () => {
    const r = mapTeamRules(RULES)
    expect(r.rules).toEqual([
      { tag: 'always', text: 'Keep the brand voice.' },
      { tag: 'ask', text: 'Ask before emailing a client.' },
    ])
    expect(r.rev).toBe('rev123')
    expect(r.pack?.id).toBe('money-movement')
    expect(r.maxRules).toBe(20)
  })

  it('maps packs with their lines, dropping an empty line', () => {
    const p = mapPacks([RULES.pack, { id: '', name: 'x', lines: [] }])
    expect(p).toHaveLength(1)
    expect(p[0].lines).toEqual([{ function: 'audit', tag: 'always', text: 'Record every transfer.' }])
  })
})

describe('the PUT bodies the editor builds', () => {
  const data = mapTeamRules(RULES)

  it('adds one line to the whole list, carrying the rev it was built from', () => {
    expect(addRuleBody(data, 'never', '  Never publish unreviewed.  ')).toEqual({
      rules: [
        { tag: 'always', text: 'Keep the brand voice.' },
        { tag: 'ask', text: 'Ask before emailing a client.' },
        { tag: 'never', text: 'Never publish unreviewed.' },
      ],
      rev: 'rev123',
    })
  })

  it('removes the line at an index, keeping the rest and the rev', () => {
    expect(removeRuleBody(data, 0)).toEqual({ rules: [{ tag: 'ask', text: 'Ask before emailing a client.' }], rev: 'rev123' })
  })

  it('changes only the pick (empty id takes it off)', () => {
    expect(packBody('money-movement')).toEqual({ pack: 'money-movement' })
    expect(packBody('')).toEqual({ pack: null })
  })
})

describe('errorWords / currentFromError', () => {
  it("keeps the server's first violation, and rewords a dead token", () => {
    const refused = new ApiError(422, 'The request was refused', 'validation', {
      violations: [{ path: 'rules.2.text', code: 'refused', message: 'The team already has this rule (rule 1).' }],
    })
    expect(errorWords(refused)).toBe('The team already has this rule (rule 1).')
    expect(errorWords(new ApiError(401, 'x', 'bad_token'))).toMatch(/without its access token/)
  })

  it('reads the current list a stale-save refusal carries, so the page can show it again', () => {
    const stale = new ApiError(422, 'The rules changed', 'validation', {
      violations: [{ path: 'rev', code: 'stale_rules', message: 'The rules were changed in another window.' }],
      current: { dept_id: 'web', rules: [{ tag: 'always', text: 'Only the other window’s rule.' }], pack: null, declined: [], rev: 'rev999' },
    })
    expect(currentFromError(stale)?.rules).toEqual([{ tag: 'always', text: 'Only the other window’s rule.' }])
    expect(currentFromError(new ApiError(500, 'boom'))).toBeNull()
  })
})

describe('the routes (fetch stubbed)', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(status = 200, body: unknown = {}) {
    const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }
  const call = (f: ReturnType<typeof vi.fn>, i = 0) => {
    const [url, init] = f.mock.calls[i] as [string, RequestInit & { headers: Record<string, string> }]
    return { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined }
  }

  it('reads teams, packs and a team’s rules at their routes', async () => {
    const f = stubFetch(200, [{ id: 'web', name: 'Web' }])
    await fetchTeams()
    stubFetch(200, [RULES.pack])
    await fetchPacks()
    const f3 = stubFetch(200, RULES)
    const r = await fetchTeamRules('web')
    expect(f.mock.calls[0][0]).toBe('/api/departments')
    expect(call(f3).url).toBe('/api/departments/web/rules')
    expect(r.rev).toBe('rev123')
  })

  it('saves the whole list with the token at PUT .../rules', async () => {
    const f = stubFetch(200, { ...RULES, rules: [{ tag: 'never', text: 'New.' }], rev: 'rev2' })
    const body = { rules: [{ tag: 'never' as const, text: 'New.' }], rev: 'rev123' }
    const r = await saveTeamRules('web', body)
    expect(call(f)).toMatchObject({ url: '/api/departments/web/rules', method: 'PUT', body })
    expect(r.rules).toEqual([{ tag: 'never', text: 'New.' }])
  })
})

describe('useRules in the served app', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('loads the rules and the packs together, then shows them', async () => {
    const f = vi.fn().mockImplementation((url: string) => ({
      ok: true,
      status: 200,
      json: async () => (url.endsWith('/rules') ? RULES : [RULES.pack]),
    }))
    vi.stubGlobal('fetch', f)
    const { result } = renderHook(() => useRules('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    if (result.current.status === 'ready') {
      expect(result.current.rules.rules).toHaveLength(2)
      expect(result.current.packs).toHaveLength(1)
    }
  })

  it("is 'missing' with no team picked", async () => {
    const { result } = renderHook(() => useRules(null))
    await waitFor(() => expect(result.current.status).toBe('missing'))
  })
})
