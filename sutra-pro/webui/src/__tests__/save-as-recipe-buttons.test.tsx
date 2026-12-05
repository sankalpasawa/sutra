/** The two "Save as a recipe" PRESSES, each from the screen the owner presses it on.
 *
 *  save-project-as-recipe.test.tsx calls the api function itself and then hands the draft to the
 *  Recipes screen by hand, so reverting either button left it green. These tests press the real
 *  control and follow the draft all the way into the editor:
 *
 *    screens/project/ProjectHeader.tsx:136-147   "Save as a recipe" on a finished project
 *    screens/AttentionScreen.tsx:628-642         "Save as recipe" on a finished run
 *
 *  Both go to POST /api/projects/{id}/save-as-recipe {} (sutra_app/orchestrator/api/recipes.py:156-159,
 *  api/recipes.ts saveAsRecipe) and then navigate('/recipes', {state:{recipeDraft}}), which opens the
 *  editor prefilled (api/recipeDraft.ts -> screens/RecipesScreen.tsx).
 *
 *  Break either call site — remove the button, drop the POST, or navigate without the draft — and
 *  these fail. The route is written by code (no model call) and fetch is stubbed, so nothing reaches
 *  a server and no quota is spent.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('../api/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/config')>()),
  LIVE: true,
}))

vi.mock('../api/events', () => ({ subscribeEvents: () => vi.fn() }))

import { saveAsRecipe as fromRecipes } from '../api/recipes'
import { saveAsRecipe as fromStartFrom } from '../api/startFrom'
import { AttentionScreen } from '../screens/AttentionScreen'
import { ProjectHeader } from '../screens/project/ProjectHeader'
import { RecipesScreen } from '../screens/RecipesScreen'
import type { ProjectSnapshot } from '../api/project'

const PROJECT = 'prj_9f8e7d6c5b4a'

/** What POST /api/projects/{id}/save-as-recipe answers (recipes.py:156-159). */
const DRAFT = {
  title: 'Close the books',
  body: {
    overview: 'Saved from a finished project.',
    procedure: ['Gather the numbers', 'Write the summary', 'Send it to the board'],
    specifications: ['One page, no jargon'],
    advice: [],
    forbidden: [],
    needs: [],
  },
  draft: true,
}

/** A finished run in Attention, with the project the draft is made from. */
const FINISHED = {
  kind: 'finished',
  tone: 'ok',
  task_id: 'tsk_000000000001',
  dept_id: 'team1',
  dept_name: 'Team 1',
  title: 'Work 1',
  status: 'done',
  text: 'Team 1 finished',
  since_s: 101,
  retry: false,
  project_id: PROJECT,
}

const snapshot = (): ProjectSnapshot => ({
  project: { id: PROJECT, title: 'Close the books', status: 'done' },
  nodes: [],
  edges: [],
  caps: {},
  spend: { usd: 1.25, calls: 3 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: 'Close the books for March',
  last_message_seq: 0,
})

interface Call {
  method: string
  url: string
  body: unknown
  token: string | null
}
let calls: Call[]

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({
      method,
      url,
      body: init.body == null ? null : JSON.parse(String(init.body)),
      token: new Headers(init.headers).get('X-Sutra-Token'),
    })
    if (method === 'POST' && url === `/api/projects/${PROJECT}/save-as-recipe`) return Promise.resolve(json(200, DRAFT))
    if (method === 'GET' && url.startsWith('/api/recipes')) return Promise.resolve(json(200, []))
    if (method === 'GET' && url === '/api/needs-you') return Promise.resolve(json(200, []))
    if (method === 'GET' && url === '/api/heads-up') return Promise.resolve(json(200, [FINISHED]))
    if (method === 'GET' && url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
    return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${method} ${url}` } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

/** The one call to that route — method, path, body and the token it carried. */
const callTo = (method: string, url: string): Call | undefined => calls.find((c) => c.method === method && c.url === url)

/** The press lands on the real Recipes screen, so "the draft reached the editor" is the editor. */
function withRecipes(screenUnderTest: React.ReactElement, at: string) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path={at} element={screenUnderTest} />
        <Route path="/recipes" element={<RecipesScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** The editor, prefilled from the draft the server answered. */
async function expectPrefilledEditor(from: string): Promise<void> {
  expect(await screen.findByRole('heading', { name: `New recipe from ${from}` })).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('Close the books')
  expect(screen.getByLabelText('What it is for')).toHaveValue('Saved from a finished project.')
  expect(screen.getByLabelText('Steps, in order')).toHaveValue('Gather the numbers\nWrite the summary\nSend it to the board')
  expect(screen.getByLabelText('The result must be like this')).toHaveValue('One page, no jargon')
}

describe('"Save as a recipe" on a finished project (ProjectHeader)', () => {
  it('POSTs /api/projects/{id}/save-as-recipe {} and opens the editor on the draft', async () => {
    withRecipes(<ProjectHeader snapshot={snapshot()} reload={vi.fn()} live="offline" />, `/project/${PROJECT}`)

    fireEvent.click(await screen.findByRole('button', { name: 'Save as a recipe' }))

    await waitFor(() => expect(callTo('POST', `/api/projects/${PROJECT}/save-as-recipe`)).toBeTruthy())
    expect(callTo('POST', `/api/projects/${PROJECT}/save-as-recipe`)).toMatchObject({ body: {}, token: expect.any(String) })
    await expectPrefilledEditor('this project')
  })

  it('is the only write the press makes: nothing is saved and no run is started', async () => {
    withRecipes(<ProjectHeader snapshot={snapshot()} reload={vi.fn()} live="offline" />, `/project/${PROJECT}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Save as a recipe' }))
    await expectPrefilledEditor('this project')

    expect(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`)).toEqual([`POST /api/projects/${PROJECT}/save-as-recipe`])
  })

  it('is not offered while the project is still running', async () => {
    const live = snapshot()
    live.project.status = 'running'
    withRecipes(<ProjectHeader snapshot={live} reload={vi.fn()} live="live" />, `/project/${PROJECT}`)

    expect(await screen.findByRole('button', { name: 'Stop everything' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save as a recipe' })).toBeNull()
  })
})

describe('one saveAsRecipe, one shape', () => {
  it('both call sites import the same function (api/recipes), not two with different return types', () => {
    expect(fromStartFrom).toBe(fromRecipes)
  })

  it('reads the draft the route really answers: a six-part body, not a string', async () => {
    const draft = await fromRecipes(PROJECT)
    expect(draft).toMatchObject({ title: 'Close the books', draft: true })
    expect(draft.body.procedure).toEqual(['Gather the numbers', 'Write the summary', 'Send it to the board'])
    expect(callTo('POST', `/api/projects/${PROJECT}/save-as-recipe`)).toMatchObject({ body: {}, token: expect.any(String) })
  })
})

describe('"Save as recipe" on a finished run (Attention)', () => {
  it('POSTs the finished run’s project and opens the editor, named after that run', async () => {
    withRecipes(<AttentionScreen />, '/attention')

    // "Finished lately" is closed until opened
    fireEvent.click(await screen.findByRole('button', { name: 'Finished lately (1)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save as recipe' }))

    await waitFor(() => expect(callTo('POST', `/api/projects/${PROJECT}/save-as-recipe`)).toBeTruthy())
    expect(callTo('POST', `/api/projects/${PROJECT}/save-as-recipe`)).toMatchObject({ body: {}, token: expect.any(String) })
    // AttentionScreen passes the run's name as `recipeDraftFrom`
    await expectPrefilledEditor('Work 1')
  })

  it('says so and stays put when the server refuses the draft', async () => {
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      if (method === 'POST' && url.endsWith('/save-as-recipe'))
        return Promise.resolve(json(404, { error: { code: 'not_found', message: 'that project was not found', details: {} } }))
      if (url === '/api/needs-you') return Promise.resolve(json(200, []))
      if (url === '/api/heads-up') return Promise.resolve(json(200, [FINISHED]))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
      return Promise.resolve(json(500, { error: { code: 'internal', message: `unexpected ${method} ${url}` } }))
    })
    withRecipes(<AttentionScreen />, '/attention')

    // "Finished lately" is closed until opened
    fireEvent.click(await screen.findByRole('button', { name: 'Finished lately (1)' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Save as recipe' }))

    expect(await screen.findByText('that project was not found')).toBeInTheDocument()
    expect(screen.queryByLabelText('Name')).toBeNull()
  })
})
