/** THE ROUTE JUNK GATE: the whole app, at every route, against live-shaped data, must print no junk.
 *
 *  The shipped bugs this makes impossible to ship again: the Vault breadcrumb that read "[object Object] / [object Object]", a
 *  `NaN` or `undefined` in a figure, markdown printed as markdown, a screen that asks for a URL nobody mapped. For each route:
 *
 *    1. the app is booted as the server serves it (`bootServed()`) and mounted at the route (`MemoryRouter initialEntries`), inside
 *       the real shell (`<App/>`), against a STRICT stub: only the URLs in `ROUTE_URLS[route]` are answered (from
 *       src/test/fixtures/live/*.json, the shapes the server really sends), and any other request throws and is reported;
 *    2. the set of GET URLs the route asked for equals `ROUTE_URLS[route]` exactly (an extra or a missing read is red), and nothing
 *       but a GET was sent;
 *    3. the route's own heading and a line of its fixture data are on screen (an empty page proves nothing);
 *    4. `junkIn(document.body)` finds nothing.
 *
 *  The fixtures hold the shapes that failed in the field: a Vault note whose `filing` is OBJECTS, five card types with `text: ""`, a
 *  1,621-character needs-you question, a table-bearing note, 120 templates and a team whose purpose is 300 characters (see the
 *  "fixtures hold the field shapes" test). No request leaves the process; nothing starts a run or spends model quota. */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTE } from '../api/cliSetup'
import { LIVE_FIXTURES, tableFor } from '../test/liveFixtures'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'
import { junkIn } from '../test/junkText'

// jsdom has no WebGL and no ResizeObserver: the Three.js scenes (graph views, the Map) are stood in for by empty boxes.
// The data they draw is the graph pane's 2D list and the screens' own text, which this gate does read.
vi.mock('../three/nest/NestCanvas', () => ({ default: () => <div data-testid="scene" /> }))

/** Every screen reads these through the shell: the sidebar's sections, projects and teams, and the open questions. */
const SHELL = ['/api/sections', '/api/departments', '/api/needs-you', '/api/heads-up', '/api/projects']
/** A page where a chat starts also asks whether a model is set up (D685), and so does the page of the models. */
const gate = (path: string): string[] => {
  const at = path.split('?')[0]
  return CHAT_ROUTE.test(at) || path === '/settings' ? ['/api/connectors/setup?refresh=true'] : []
}

/** What the index of Settings and of the logs counts and marks. */
const INDEX = ['/api/recurring', '/api/notes', '/api/ops/doctor']

/** How much is on the two shelves that are lists of the server, and the first page of the one that is open. */
const shelves = (open?: 'template' | 'skill'): string[] => [...(['template', 'skill'] as const).map((kind) => `/api/vault/library?kind=${kind}&offset=0&limit=1`), ...(open ? [`/api/vault/library?kind=${open}&offset=0&limit=10`] : [])]

const REPORT = 'departments/web/runs/r1/report.md'
const ENC_REPORT = encodeURIComponent(REPORT)
const PLAN = 'prj_0a1b2c3d4e5f'

/** What the page of a run reads whatever it shows, and what the chat at its right reads. */
const RUN = ['/api/departments/web-design', '/api/state?dept=web-design&since=0', '/api/state?dept=web-design&since=6', '/api/map?dept=web-design', '/api/artifacts?dept=web-design', '/api/departments/web-design/runs']
/** The order of the workflows, which the plan and a finished run read. */
const GRAPH = '/api/artifact?name=graph.json&dept=web-design'
const RUN_CHAT = ['/api/chats?node_id=web-design&include=archived&own=true', '/api/chats/cs_dept_web-design', '/api/chats/cs_dept_web-design/messages?after=0&limit=200', '/api/teams/web-design/agents']

/** What the page of a project of several teams reads whatever it shows: the project's own record, what each team did, and the chat of the first team that has one. */
const PLAN_TEAMS = ['studio-site', 'bean-there', 'web-design']
const PLAN_HEADING = 'The next work is being handed out.'
const PROJECT = [
  `/api/projects/${PLAN}`, `/api/projects/${PLAN}/audit?after=0&limit=500`, `/api/projects/${PLAN}/messages?after=0&limit=500`,
  ...PLAN_TEAMS.flatMap((t) => [`/api/departments/${t}`, `/api/state?dept=${t}&since=0`, `/api/map?dept=${t}`, `/api/artifacts?dept=${t}`]),
  ...RUN_CHAT.slice(1),
]
/** What a project page reads again of the teams at work, some seconds after it opened. On a busy computer a test is still there when that begins: it is answered, and it is no read too many. */
const BEAT = ['/api/state?dept=web-design&since=6', '/api/state?dept=bean-there&since=1']
const beatOf = (path: string): string[] => (path.startsWith('/project/') ? BEAT : [])

/** What every view of the Agent Org reads. */
const ORG = ['/api/chart/standing', '/api/chart', '/api/chart/notes', '/api/chart/changes?limit=500&newest=true', '/api/chats?own=true', '/api/ops/usage?period=month&include_stub=0']

interface RouteCase {
  /** the address inside the router */
  path: string
  /** the URLs the route reads, besides the shell's four. Sorted-equal to what the route asked for. */
  urls: string[]
  /** how the route announces itself: a level-1 heading */
  heading?: string | RegExp
  /** a line of the route's fixture data, proving the page drew the data and not an empty state */
  shows: string | RegExp
}

const ROUTE_URLS: RouteCase[] = [
  { path: '/', heading: 'What should we make next?', shows: '$20 budget', urls: ['/api/ops/welcome', '/api/engine/sandbox', '/api/limits', '/api/engine/settings'] },
  { path: '/?chat=1', heading: 'What should we make next?', shows: 'Yes. I am asking the web team to start on it.', urls: ['/api/ops/welcome', '/api/engine/sandbox', '/api/limits', '/api/engine/settings', '/api/chats/cs_org', '/api/chats/cs_org/messages?after=0&limit=200'] },
  { path: '/attention', heading: '1 thing needs you.', shows: /The team has used the whole budget for this run/, urls: ['/api/engine/sandbox', '/api/limits', '/api/results', '/api/state?dept=web-design&since=1000000000', '/api/map?dept=web-design'] },
  {
    path: '/agent-org',
    heading: '1 team: 1 waits for you.',
    shows: 'The strong edge is the part that is built',
    urls: ORG,
  },
  { path: '/agent-org?view=list', heading: '1 team: 1 waits for you.', shows: /Design and build the marketing site/, urls: ORG },
  { path: '/agent-org?view=changes', heading: '1 change waits for your yes.', shows: 'Operations moves into sutra-pulse with its 1 run and its files', urls: [...ORG, '/api/chart/changes/chg-0003/impact'] },
  {
    path: '/agent-org?node=web-design',
    heading: '1 team: 1 waits for you.',
    shows: '$3.10 in all',
    urls: [...ORG, '/api/ops/usage?period=all&include_stub=0', '/api/state?dept=web-design&since=0', '/api/map?dept=web-design', '/api/artifacts?dept=web-design', '/api/departments/web-design/rules'],
  },
  { path: '/work', heading: '4 pieces of work since 25 Nov.', shows: 'Write the menu for my cafe', urls: ['/api/work?limit=25', '/api/work/count', '/api/work/tags'] },
  { path: '/recipes', heading: 'Work you can start again.', shows: 'Never send a letter without a yes.', urls: ['/api/recipes', '/api/recipes?archived=1', '/api/recipes/rcp_00112233aabb'] },
  { path: '/library', heading: 'The builders start from 120 templates.', shows: 'Template 1', urls: [...shelves('template'), '/api/results', '/api/shared-library?dept=web-design'] },
  { path: '/library?tab=skills', heading: 'The builders have 5 skills.', shows: 'Write a letter that arrives', urls: [...shelves('skill'), '/api/results', '/api/shared-library?dept=web-design'] },
  { path: '/library?tab=artifacts', heading: 'Everything the teams made.', shows: 'Landing page for the pilates studio', urls: [...shelves(), '/api/results', '/api/shared-library?dept=web-design'] },
  { path: '/vault', heading: 'What your teams wrote down.', shows: /plans, reports and rules/, urls: ['/api/vault/tree', '/api/chart/standing'] },
  {
    path: `/vault?note=${ENC_REPORT}`,
    heading: 'Run report',
    shows: /Written by the Chief of Staff/,
    urls: ['/api/vault/tree', '/api/chart/standing', `/api/vault/doc?path=${ENC_REPORT}`, `/api/vault/links?path=${ENC_REPORT}`],
  },
  { path: '/vault?view=links', heading: /^\d+ notes in 1 project, with 2 links between them\.$/, shows: 'Notes without a link', urls: ['/api/vault/tree', '/api/chart/standing', '/api/vault/graph?scope=global'] },
  { path: '/settings', heading: 'Claude is ready.', shows: 'Who does the work', urls: [...INDEX, '/api/connectors/status', '/api/connectors/policy', '/api/connectors/models'] },
  { path: '/settings?group=usage', shows: 'Where it went', urls: [...INDEX, '/api/limits', '/api/ops/usage?period=month&include_stub=0'] },
  { path: '/settings?group=workdir', shows: '~/Sutra Projects/sutra-pulse', urls: [...INDEX, '/api/connectors/workdir', '/api/teams/folders'] },
  { path: '/settings?group=notices', heading: 'You hear from Sutra when it needs you.', shows: 'Something is finished', urls: [...INDEX, '/api/ops/attention'] },
  { path: '/settings?group=recurring', shows: 'Send the invoices', urls: INDEX },
  { path: '/settings?group=notes', heading: 'What every team knows about you.', shows: 'Invoices go out on the first Monday.', urls: INDEX },
  { path: '/settings?group=engine', heading: 'How the teams work.', shows: 'Money and time', urls: [...INDEX, '/api/engine/settings', '/api/engine/sandbox', '/api/health', '/api/config'] },
  { path: '/settings?group=look', shows: 'Size of the text', urls: INDEX },
  { path: '/settings?group=about', shows: 'Keep a safe copy', urls: [...INDEX, '/api/ops/update-setting', '/api/ops/info', '/api/ops/backup'] },
  { path: '/logs?tab=health', heading: 'Everything works.', shows: 'version 3.12.7', urls: [...INDEX, '/api/ops/info'] },
  { path: '/settings/diagnostics', heading: 'Your runs waited 66 min for you.', shows: 'Letters to suppliers', urls: [...INDEX, '/api/diagnostics/overview?limit=50'] },
  { path: '/settings/diagnostics?run=tsk_00000000b002', heading: 'It took 22 minutes and $5.00. One of your points is still open.', shows: 'The app put a small fault in the plan right by itself', urls: ['/api/diagnostics/overview?limit=50', '/api/diagnostics/runs/tsk_00000000b002'] },
  { path: '/settings/diagnostics?run=tsk_00000000b002&tab=work', heading: '4 workflows planned, 3 built.', shows: 'Thank-you page', urls: ['/api/diagnostics/overview?limit=50', '/api/diagnostics/runs/tsk_00000000b002'] },
  { path: '/settings/diagnostics?run=tsk_00000000b002&tab=record', heading: '29 records. 1 thing is not in the record.', shows: 'The run ended: stopped', urls: ['/api/diagnostics/overview?limit=50', '/api/diagnostics/runs/tsk_00000000b002'] },
  { path: '/settings/diagnostics?run=tsk_00000000b002&tab=compare', heading: 'It cost $0.35 more and took as long.', shows: 'Passed at the first try', urls: ['/api/diagnostics/overview?limit=50', '/api/diagnostics/runs/tsk_00000000b002', '/api/diagnostics/runs/tsk_00000000b001'] },
  { path: '/logs', heading: 'Every step, and whether it passed.', shows: 'the refund email is drafted', urls: [...INDEX, '/api/ops/info', '/api/atoms/log?after=0&limit=500'] },
  {
    path: '/raw',
    heading: 'Every word between the app and the models.',
    shows: 'The menu page comes first.',
    urls: ['/api/chart/standing', '/api/runlist?dept=web-design', '/api/calls?dept=web-design&offset=0&limit=50&order=new', '/api/call?dept=web-design&id=2'],
  },
  { path: '/new', heading: 'Name it, and say where its files live.', shows: 'A folder I already have', urls: ['/api/engine/settings'] },
  { path: '/chat/cs_org', shows: 'Yes. I am asking the web team to start on it.', urls: ['/api/chats?own=true', '/api/chats/cs_org', '/api/chats/cs_org/messages?after=0&limit=200'] },
  {
    path: '/team/web-design',
    shows: 'Reading your request.',
    urls: [...RUN, ...RUN_CHAT],
  },
  { path: '/team/web-design?tab=plan&side=workflow&of=W-3', shows: 'An order at 08:20 was taken.', urls: [...RUN, GRAPH, '/api/workflow?dept=web-design&id=W-3'] },
  { path: '/team/web-design?tab=plan&side=agent&of=identity', shows: 'Wrote the charter', urls: [...RUN, GRAPH, '/api/activity?dept=web-design&run=j2-20261201-090000-0001&who=identity', '/api/teams/web-design/agents', '/api/agent-counters?dept=web-design', '/api/calls?dept=web-design&run=j2-20261201-090000-0001&fn=identity&limit=1&order=new'] },
  { path: '/team/web-design?tab=plan&side=decisions', shows: 'The kitchen is closed on Mondays.', urls: [...RUN, GRAPH, '/api/decisions?dept=web-design', '/api/teams/web-design/memory'] },
  { path: '/team/web-design?tab=plan&side=earlier', shows: 'None. This is the first one.', urls: [...RUN, GRAPH, '/api/changes?dept=web-design', '/api/runlist?dept=web-design'] },
  { path: '/team/web-design/knows', heading: 'What the team knows before it begins.', shows: 'The card is printed every spring.', urls: ['/api/departments/web-design', '/api/teams/web-design/files', '/api/teams/web-design/instructions', '/api/teams/web-design/memory', '/api/teams/web-design/context'] },
  {
    // a team whose last real run left a 600,000-byte log: its Result tab opens on the log's LAST page, 250,000 bytes of it, in one read (PAG-11)
    path: '/team/quarterly-report?tab=result',
    shows: 'Open run.log',
    urls: [
      '/api/departments/quarterly-report',
      '/api/departments/quarterly-report/runs',
      '/api/state?dept=quarterly-report&since=0',
      '/api/artifacts?dept=quarterly-report',
      '/api/map?dept=quarterly-report',
      '/api/chats?node_id=quarterly-report&include=archived&own=true',
      '/api/teams/quarterly-report/agents',
      '/api/artifact?name=receipts.jsonl&dept=quarterly-report',
      '/api/artifacts/groups?dept=quarterly-report',
      '/api/run-output?dept=quarterly-report&id=rr-quarter-1',
      '/api/run-output/result?dept=quarterly-report&id=rr-quarter-1&limit=250003&offset=350000',
    ],
  },
  {
    // a team that builds a page: its Page tab reads the run, what it made, and the page's own source (for the parts a change can be asked of)
    path: '/team/bean-there?tab=page',
    shows: 'Ask for a change',
    urls: ['/api/departments/bean-there', '/api/departments/bean-there/runs', '/api/state?dept=bean-there&since=0', '/api/artifacts?dept=bean-there', '/api/map?dept=bean-there', '/api/chats?node_id=bean-there&include=archived&own=true', '/api/teams/bean-there/agents', '/api/state?dept=bean-there&since=1', '/api/artifact?name=site%2Findex.html&dept=bean-there'],
  },
  { path: `/project/${PLAN}`, heading: PLAN_HEADING, shows: 'Gmail to Slack digest agent', urls: PROJECT },
  { path: `/project/${PLAN}?tab=plan`, heading: PLAN_HEADING, shows: 'what studio-site made', urls: [...PROJECT, '/api/teams/studio-site/files', '/api/teams/bean-there/files'] },
  // two of its teams made a page: the first of them is shown
  { path: `/project/${PLAN}?tab=page`, heading: PLAN_HEADING, shows: 'Ask for a change', urls: [...PROJECT, '/api/artifact?name=site%2Findex.html&dept=studio-site'] },
  { path: `/project/${PLAN}?side=activity`, heading: PLAN_HEADING, shows: 'Everything', urls: [...PROJECT.filter((u) => !RUN_CHAT.includes(u)), ...PLAN_TEAMS.map((t) => `/api/decisions?dept=${t}`)] },
]

let harness: Harness | null = null
let unboot: (() => void) | null = null
// A page is fetched when it is first opened. On a busy computer the first reading of its code takes longer than a test waits, so it is read once before the tests.
beforeAll(async () => {
  for (const read of [...Object.values(import.meta.glob('../screens/*Screen.tsx')), () => import('../screens/team/knows/KnowsPage'), () => import('../components/chat/ChatPage'), () => import('../App')]) await read()
  vi.resetModules()
}, 180_000)
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {}) // jsdom: "Not implemented"
})
afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
  harness?.restore()
  harness = null
  unboot?.()
  unboot = null
  vi.resetModules()
})

/** Let anything the route fires a moment after its first paint land (a late, unmapped read would be recorded in `unmatched`). */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 150))
  })
}

async function open(c: RouteCase): Promise<Harness> {
  unboot = bootServed()
  const h = routeFetch(tableFor([...SHELL, ...gate(c.path), ...c.urls, ...beatOf(c.path)]))
  harness = h
  vi.resetModules()
  const { default: App } = await import('../App')
  render(
    <MemoryRouter initialEntries={[c.path]}>
      <App />
    </MemoryRouter>,
  )
  return h
}

const asked = (h: Harness, path: string): string[] => [...new Set(h.calls().filter((c) => !beatOf(path).includes(c.url)).map((c) => `${c.method} ${c.url}`))].sort()

describe('every route prints no junk, with live-shaped data, asking for exactly the URLs it should', () => {
  it.each(ROUTE_URLS.map((c) => [c.path, c] as const))('%s', async (_path, c) => {
    const h = await open(c)
    const want = [...SHELL, ...gate(c.path), ...c.urls].map((u) => `GET ${u}`).sort()

    // the route asked for exactly its URLs (a missing read never arrives; an extra one throws below)
    await waitFor(() => expect(asked(h, c.path)).toEqual(want), { timeout: 20_000 })
    // the route's own heading and a line of its data are on screen (the data check is read last, so junk on the page is named first)
    if (c.heading) expect(await screen.findByRole('heading', { level: 1, name: c.heading })).toBeInTheDocument()
    const drawn = await screen.findAllByText(c.shows).then(
      (found) => found.length > 0,
      () => false,
    )
    await settle()

    expect(h.unmatched(), 'the route asked for a URL that is not in its list').toEqual([])
    expect(asked(h, c.path)).toEqual(want)
    expect(h.calls().every((x) => x.method === 'GET')).toBe(true)
    expect(screen.queryByText(/This page could not be shown/i)).toBeNull()
    expect(junkIn(document.body), 'junk text on the page').toEqual([])
    expect(drawn, `the route did not draw its data (${String(c.shows)})`).toBe(true)
  }, 45_000)
})

describe('the fixtures hold the shapes that failed in the field', () => {
  const doc = LIVE_FIXTURES[`/api/vault/doc?path=${ENC_REPORT}`] as { filing: { department: unknown; run: unknown; agent: unknown }; content: string }
  const messages = (LIVE_FIXTURES['/api/chats/cs_org/messages?after=0&limit=200'] as { messages: Array<{ kind: string; text: string; card?: { type: string } }> }).messages
  const needs = LIVE_FIXTURES['/api/needs-you'] as Array<{ text: string }>
  const departments = LIVE_FIXTURES['/api/departments'] as Array<{ id: string; purpose: string }>
  const templates = LIVE_FIXTURES['/api/vault/library?kind=template&offset=0&limit=10'] as { total: number }

  it('a Vault note whose filing is OBJECTS, and whose body holds a table', () => {
    expect(typeof doc.filing.department).toBe('object')
    expect(typeof doc.filing.run).toBe('object')
    expect(typeof doc.filing.agent).toBe('object')
    expect(doc.content).toMatch(/^\| --- \| --- \| --- \|$/m)
  })

  it('five card types that arrive with text ""', () => {
    const empty = messages.filter((m) => m.kind === 'card' && m.text === '')
    expect(new Set(empty.map((m) => m.card?.type)).size).toBe(5)
  })

  it('a 1,621-character needs-you question', () => {
    expect(needs[0].text.split('\nOption 1')[0]).toHaveLength(1621)
  })

  it('120 templates, and a team whose purpose is 300 characters', () => {
    expect(templates.total).toBe(120)
    expect(departments.find((d) => d.id === 'web-design')?.purpose).toHaveLength(300)
  })

  it('the note page draws the table as a table, not as pipes', async () => {
    const note = ROUTE_URLS.find((c) => c.path.startsWith('/vault?note='))!
    await open(note)
    await screen.findByRole('heading', { level: 1, name: 'Run report' })
    const table = await screen.findByRole('table')
    expect(within(table).getByText('identity')).toBeInTheDocument()
  })
})
