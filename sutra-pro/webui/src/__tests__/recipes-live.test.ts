import { ApiError } from '../api/client'
import {
  UNREACHABLE,
  archiveRecipe,
  copyRecipe,
  createRecipe,
  exportUrl,
  fetchRecipe,
  fetchRecipes,
  formFromRecipe,
  importRecipe,
  mapRecipe,
  mapRecipeList,
  newClientId,
  normalizeBody,
  payloadFromForm,
  refusalWords,
  revertRecipe,
  splitBlanks,
  startRecipe,
  updateRecipe,
} from '../api/recipes'
import type { LiveRecipe } from '../api/recipes'

const RID = 'rcp_0123456789ab'

/** Rows shaped like RecipeService.list (sutra_app/orchestrator/recipes.py:169-176). */
const ROWS = [
  { id: RID, title: 'Menu', kind: 'own', status: 'active', version: 3, overview: 'Write the menu in $1 words.', updated_at: '2026-11-28T09:12:00Z' },
  { id: 'rcp_ba9876543210', title: 'Tidy docs', kind: 'own', status: 'active', version: 1, overview: '', updated_at: '2026-10-20T08:30:00Z' },
  { id: 'starter-explain-this-folder', title: 'Explain this folder', kind: 'starter', status: 'active', version: 1, overview: 'A plain guide.', updated_at: null },
  { id: '../etc/passwd', title: 'Not a recipe', kind: 'own', status: 'active', version: 1, overview: '', updated_at: null },
]

describe('mapRecipeList', () => {
  const list = mapRecipeList(ROWS)

  it("splits the owner's recipes from the starters, each in the server's order", () => {
    expect(list.own.map((r) => r.title)).toEqual(['Menu', 'Tidy docs'])
    expect(list.starters.map((r) => r.id)).toEqual(['starter-explain-this-folder'])
  })

  it('keeps the real version, overview and date: nothing invented', () => {
    expect(list.own[0]).toEqual({
      id: RID,
      title: 'Menu',
      kind: 'own',
      archived: false,
      version: 3,
      overview: 'Write the menu in $1 words.',
      updatedAt: '2026-11-28T09:12:00Z',
    })
    expect(list.starters[0]).toMatchObject({ kind: 'starter', version: 1, updatedAt: null })
  })

  it('leaves out a row whose id the server could never answer, and reads a put-away row as archived', () => {
    expect([...list.own, ...list.starters].some((r) => r.id.includes('..'))).toBe(false)
    expect(mapRecipeList([{ ...ROWS[0], status: 'archived' }]).own[0].archived).toBe(true)
  })

  it('is empty for an answer that is not a list (a fresh install has only the starters)', () => {
    expect(mapRecipeList(null)).toEqual({ own: [], starters: [] })
    expect(mapRecipeList({ error: 'x' })).toEqual({ own: [], starters: [] })
  })
})

describe('mapRecipe', () => {
  /** GET /api/recipes/{id}?version=2, shaped like RecipeService.get (recipes.py:184-197). */
  const raw: LiveRecipe = {
    id: RID,
    title: 'Menu',
    kind: 'own',
    status: 'active',
    version: 2,
    current_version: 3,
    body: {
      overview: 'For the cafe.',
      procedure: ['Ask', 'Write in $1 words'],
      specifications: [],
      advice: ['Keep it short'],
      forbidden: ['Never invent a dish'],
      needs: [{ label: 'How many words' }],
    },
    versions: [
      { version: 1, note: 'first version', created_at: '2026-11-02T10:05:00Z', sha256: 'a' },
      { version: 3, note: 'back to version 1', created_at: '2026-11-28T09:12:00Z', sha256: 'c' },
      { version: 2, note: 'shorter', created_at: '2026-11-14T16:40:00Z', sha256: 'b' },
    ],
    updated_at: '2026-11-28T09:12:00Z',
  }

  it('shows an earlier version as one, with the history newest first and the one in use marked', () => {
    const r = mapRecipe(raw)
    expect(r).toMatchObject({ shownVersion: 2, currentVersion: 3, readingOld: true, archived: false })
    expect(r.versions.map((v) => [v.version, v.inUse, v.note])).toEqual([
      [3, true, 'back to version 1'],
      [2, false, 'shorter'],
      [1, false, 'first version'],
    ])
    expect(r.body.needs).toEqual([{ label: 'How many words' }])
  })

  it('reads a starter: version 1, no history, never "an earlier version"', () => {
    const s = mapRecipe({ ...raw, id: 'starter-weekly-folder-health', kind: 'starter', version: 1, current_version: undefined, versions: [], updated_at: null })
    expect(s).toMatchObject({ kind: 'starter', shownVersion: 1, currentVersion: 1, readingOld: false, versions: [], updatedAt: null })
  })

  it('fills in parts the wire left out, dropping empty lines but keeping every need in its place', () => {
    expect(normalizeBody({ procedure: ['Ask', '  ', 'Write'], needs: [{ label: 'A' }, {}, { label: 'C' }] })).toEqual({
      overview: '',
      procedure: ['Ask', 'Write'],
      specifications: [],
      advice: [],
      forbidden: [],
      needs: [{ label: 'A' }, { label: '' }, { label: 'C' }],
    })
  })
})

describe('the editor and the body the server checks', () => {
  it('splits lines, drops blank ones and makes each "asks for" line a need', () => {
    const p = payloadFromForm({
      title: ' Menu ',
      overview: ' For the cafe ',
      procedure: 'Ask\n\n  Write in $1 words  \n',
      specifications: '',
      advice: '',
      forbidden: 'Never invent',
      needs: 'Words\n',
      note: ' shorter ',
    })
    expect(p).toEqual({
      title: 'Menu',
      body: {
        overview: 'For the cafe',
        procedure: ['Ask', 'Write in $1 words'],
        specifications: [],
        advice: [],
        forbidden: ['Never invent'],
        needs: [{ label: 'Words' }],
      },
      note: 'shorter',
    })
  })

  it('turns a recipe back into the same fields, so Change sends the words it showed', () => {
    const body = normalizeBody({ overview: 'x', procedure: ['a', 'b'], forbidden: ['c'], needs: [{ label: 'd' }] })
    const form = formFromRecipe('Menu', body)
    expect(form.procedure).toBe('a\nb')
    expect(payloadFromForm(form)).toEqual({ title: 'Menu', body, note: '' })
  })
})

describe('splitBlanks', () => {
  it('finds $1 to $9; $$ is one dollar sign', () => {
    expect(splitBlanks('Look at the last $1 commits')).toEqual([
      { kind: 'text', text: 'Look at the last ' },
      { kind: 'blank', n: 1 },
      { kind: 'text', text: ' commits' },
    ])
    expect(splitBlanks('Under $$5, see $2')).toEqual([
      { kind: 'text', text: 'Under $5, see ' },
      { kind: 'blank', n: 2 },
    ])
    expect(splitBlanks('$0 and $ alone')).toEqual([{ kind: 'text', text: '$0 and $ alone' }])
  })
})

describe('refusalWords', () => {
  it("keeps the server's own sentence from its error envelope", () => {
    const data = { error: { code: 'validation', message: 'A recipe needs at least one step in its procedure', details: {} } }
    expect(refusalWords(422, data)).toBe('A recipe needs at least one step in its procedure')
  })

  it('names what the framework refused, and rewords a dead launch token', () => {
    const v = { error: { code: 'validation', message: 'The request was refused', details: { violations: [{ path: 'body.note', code: 'string_too_long', message: 'String should have at most 200 characters' }] } } }
    expect(refusalWords(422, v)).toBe('The request was refused: String should have at most 200 characters')
    expect(refusalWords(401, { error: { code: 'bad_token', message: 'A valid X-Sutra-Token header is required' } })).toMatch(/without its access token/)
  })

  it('says the status when there is no envelope', () => {
    expect(refusalWords(404, { detail: 'Not Found' })).toBe('Sutra Pro answered 404. Try again.')
  })
})

describe('newClientId', () => {
  it("fits StartIn.client_id and differs per form", () => {
    const a = newClientId()
    expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(newClientId()).not.toBe(a)
  })
})

describe('the routes (fetch stubbed: nothing reaches a server)', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubFetch(status = 200, body: unknown = {}) {
    const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }
  const sent = (f: ReturnType<typeof vi.fn>, i = 0) => {
    const [url, init] = f.mock.calls[i] as [string, RequestInit & { headers: Record<string, string> }]
    return { url, method: init.method, token: init.headers['X-Sutra-Token'], body: JSON.parse(String(init.body)) }
  }

  it('reads the list, and the put-away list with archived=1', async () => {
    const f = stubFetch(200, ROWS)
    expect((await fetchRecipes(false)).own).toHaveLength(2)
    expect(f.mock.calls[0][0]).toBe('/api/recipes')
    await fetchRecipes(true)
    expect(f.mock.calls[1][0]).toBe('/api/recipes?archived=1')
  })

  it('reads one recipe or one of its versions, and asks nothing for an id of another shape', async () => {
    const f = stubFetch(200, { id: RID, title: 'Menu', kind: 'own', status: 'active', version: 1, current_version: 1, body: {}, versions: [], updated_at: null })
    await fetchRecipe(RID)
    await fetchRecipe(RID, 2)
    expect(f.mock.calls.map((c) => c[0])).toEqual([`/api/recipes/${RID}`, `/api/recipes/${RID}?version=2`])
    await expect(fetchRecipe('../x')).rejects.toMatchObject({ status: 404 })
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('saves a new recipe and a change with the launch token, at their own routes', async () => {
    const f = stubFetch(201, { id: RID, version: 1 })
    const p = { title: 'Menu', body: normalizeBody({ procedure: ['Ask'] }), note: '' }
    expect(await createRecipe(p)).toEqual({ id: RID, version: 1 })
    expect(sent(f)).toEqual({ url: '/api/recipes', method: 'POST', token: expect.any(String), body: p })
    await updateRecipe(RID, p)
    expect(sent(f, 1)).toMatchObject({ url: `/api/recipes/${RID}`, method: 'PUT', body: p })
  })

  it('goes back, puts away, copies and reads a file, each with its exact body', async () => {
    const f = stubFetch(200, {})
    await revertRecipe(RID, 1)
    await archiveRecipe(RID, true)
    await copyRecipe('starter-explain-this-folder')
    await importRecipe('# Menu\n## Procedure\n- Ask')
    expect([0, 1, 2, 3].map((i) => [sent(f, i).url, sent(f, i).body])).toEqual([
      [`/api/recipes/${RID}/revert`, { version: 1 }],
      [`/api/recipes/${RID}/archive`, { archived: true }],
      ['/api/recipes/starter-explain-this-folder/copy', {}],
      ['/api/recipes/import', { markdown: '# Menu\n## Procedure\n- Ask' }],
    ])
  })

  it('wires Start to its route with the blanks and the form’s one client id', async () => {
    const f = stubFetch(202, { message_id: 9, turn: 'queued', duplicate: false, client_id: 'form-id-0001', recipe: 'Menu' })
    const answer = await startRecipe(RID, ['twenty'], 'form-id-0001')
    expect(sent(f)).toMatchObject({ url: `/api/recipes/${RID}/start`, method: 'POST', body: { blanks: ['twenty'], client_id: 'form-id-0001' } })
    expect(answer).toMatchObject({ duplicate: false, turn: 'queued' })
  })

  it("rejects with the server's own sentence, or says plainly that Sutra Pro is not there", async () => {
    stubFetch(422, { error: { code: 'validation', message: '“Words”: That line is empty.', details: {} } })
    const refused = startRecipe(RID, [''], 'form-id-0001')
    await expect(refused).rejects.toBeInstanceOf(ApiError)
    await expect(refused).rejects.toMatchObject({ status: 422, message: '“Words”: That line is empty.' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(copyRecipe(RID)).rejects.toMatchObject({ status: 0, message: UNREACHABLE })
  })

  it('saves a recipe as a file from its export route', () => {
    expect(exportUrl('starter-explain-this-folder')).toBe('/api/recipes/starter-explain-this-folder/export')
  })
})
