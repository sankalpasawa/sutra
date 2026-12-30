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
  normalizeBody,
  payloadFromForm,
  refusalWords,
  requestText,
  revertRecipe,
  splitBlanks,
  updateRecipe,
} from '../api/recipes'
import type { LiveRecipe } from '../api/recipes'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

const RID = 'rcp_0123456789ab'

/** Rows shaped like RecipeService.list (sutra_app/orchestrator/recipes.py:169-176). */
const ROWS = [
  { id: RID, title: 'Menu', kind: 'own', status: 'active', version: 3, overview: 'Write the menu in $1 words.', updated_at: '2026-11-28T09:12:00Z', used: 4, last_used: '2026-11-29T09:12:00Z' },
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
      used: 4,
      lastUsed: '2026-11-29T09:12:00Z',
    })
    expect(list.starters[0]).toMatchObject({ kind: 'starter', version: 1, used: 0, lastUsed: null })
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
    expect(s).toMatchObject({ kind: 'starter', shownVersion: 1, currentVersion: 1, readingOld: false, versions: [], lastUsed: null, lastTime: null, origin: null })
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

describe('requestText', () => {
  const body = normalizeBody({ overview: 'The pay of $1.', procedure: ['Read $2', 'It costs $$5'], specifications: ['Adds up'], advice: ['Ask first'], forbidden: ['Never send it'], needs: [{ label: 'Month' }, { label: 'File' }] })

  it('is the text the server writes for the same recipe (recipes.py _compose), so its start is found and counted', () => {
    expect(requestText('Pay', body, ['May', 'hours.csv'])).toBe(
      ['Use my recipe “Pay”. The pay of May.', 'Do these steps in order:', '1. Read hours.csv', '2. It costs $5', 'The result must be like this:', '- Adds up', 'Good to know:', '- Ask first', 'Never do these:', '- Never send it'].join('\n'),
    )
  })

  it('leaves out a part that is empty, and ends with what is wanted this time', () => {
    expect(requestText('Pay', { ...body, overview: '', specifications: [], advice: [], forbidden: [] }, ['May', 'x'], ' In euros. ')).toBe('Use my recipe “Pay”.\nDo these steps in order:\n1. Read x\n2. It costs $5\nThis time also: In euros.')
  })
})

describe('the routes (fetch served by the live harness: exact URLs, nothing reaches a server)', () => {
  let h: Harness | null = null
  afterEach(() => {
    h?.restore()
    h = null
  })

  /** Every write is recorded with the launch token its request carried. */
  const tokens: unknown[] = []
  beforeEach(() => {
    tokens.length = 0
  })
  const answer =
    (body: unknown, status = 200) =>
    (init: { headers?: HeadersInit }) => {
      tokens.push((init.headers as Record<string, string> | undefined)?.['X-Sutra-Token'])
      return jsonResponse(body, status)
    }
  const writes = (harness: Harness) => harness.calls().filter((c) => c.method !== 'GET')

  it('reads the list, and the put-away list with archived=1', async () => {
    h = routeFetch({ 'GET /api/recipes': ROWS, 'GET /api/recipes?archived=1': ROWS })
    expect((await fetchRecipes(false)).own).toHaveLength(2)
    await fetchRecipes(true)
    expect(h.calls()).toEqual([
      { method: 'GET', url: '/api/recipes' },
      { method: 'GET', url: '/api/recipes?archived=1' },
    ])
  })

  it('reads one recipe or one of its versions, and asks nothing for an id of another shape', async () => {
    const one = { id: RID, title: 'Menu', kind: 'own', status: 'active', version: 1, current_version: 1, body: {}, versions: [], updated_at: null }
    h = routeFetch({ [`GET /api/recipes/${RID}`]: one, [`GET /api/recipes/${RID}?version=2`]: one })
    await fetchRecipe(RID)
    await fetchRecipe(RID, 2)
    await expect(fetchRecipe('../x')).rejects.toMatchObject({ status: 404 })
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual([`GET /api/recipes/${RID}`, `GET /api/recipes/${RID}?version=2`])
    expect(h.unmatched()).toEqual([])
  })

  it('saves a new recipe and a change with the launch token, at their own routes', async () => {
    h = routeFetch({ 'POST /api/recipes': answer({ id: RID, version: 1 }, 201), [`PUT /api/recipes/${RID}`]: answer({ id: RID, version: 2 }) })
    const p = { title: 'Menu', body: normalizeBody({ procedure: ['Ask'] }), note: '' }
    expect(await createRecipe(p)).toEqual({ id: RID, version: 1 })
    await updateRecipe(RID, p)
    expect(writes(h)).toEqual([
      { method: 'POST', url: '/api/recipes', body: p },
      { method: 'PUT', url: `/api/recipes/${RID}`, body: p },
    ])
    expect(tokens).toEqual([expect.any(String), expect.any(String)])
    expect(tokens.every((t) => typeof t === 'string' && t.length > 0)).toBe(true)
  })

  it('goes back, puts away, copies and reads a file, each with its exact body', async () => {
    h = routeFetch({
      [`POST /api/recipes/${RID}/revert`]: {},
      [`POST /api/recipes/${RID}/archive`]: {},
      'POST /api/recipes/starter-explain-this-folder/copy': {},
      'POST /api/recipes/import': {},
    })
    await revertRecipe(RID, 1)
    await archiveRecipe(RID, true)
    await copyRecipe('starter-explain-this-folder')
    await importRecipe('# Menu\n## Procedure\n- Ask')
    expect(writes(h).map((c) => [c.method, c.url, c.body])).toEqual([
      ['POST', `/api/recipes/${RID}/revert`, { version: 1 }],
      ['POST', `/api/recipes/${RID}/archive`, { archived: true }],
      ['POST', '/api/recipes/starter-explain-this-folder/copy', {}],
      ['POST', '/api/recipes/import', { markdown: '# Menu\n## Procedure\n- Ask' }],
    ])
  })

  it("rejects with the server's own sentence, or says plainly that Sutra Pro is not there", async () => {
    h = routeFetch({
      [`POST /api/recipes/${RID}/revert`]: () => errorEnvelope(422, 'validation', 'There is no version 9.'),
      [`POST /api/recipes/${RID}/copy`]: () => {
        throw new TypeError('Failed to fetch')
      },
    })
    const refused = revertRecipe(RID, 9)
    await expect(refused).rejects.toBeInstanceOf(ApiError)
    await expect(refused).rejects.toMatchObject({ status: 422, message: 'There is no version 9.' })
    await expect(copyRecipe(RID)).rejects.toMatchObject({ status: 0, message: UNREACHABLE })
  })

  it('saves a recipe as a file from its export route', () => {
    expect(exportUrl('starter-explain-this-folder')).toBe('/api/recipes/starter-explain-this-folder/export')
  })
})
