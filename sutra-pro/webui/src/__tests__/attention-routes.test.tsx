import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { bootServed, errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'

/** Every way out of the Attention screen lands on the right route: a plan id (`prj_` + 12 hex) opens `/project/<id>`, a team id
 *  opens `/team/<id>`. A plan id never goes to a team route and a team id never to a plan route. */

const PLAN = 'prj_0123456789ab'
const TASK = (n: number): string => `tsk_${String(n).padStart(12, '0')}`

const problem = (over: Record<string, unknown>): Record<string, unknown> => ({
  kind: 'problem',
  tone: 'err',
  task_id: TASK(1),
  dept_id: 'web-design',
  dept_name: 'Web design',
  title: 'Sort',
  status: 'crashed',
  text: 'Web design ran into a problem',
  since_s: 60,
  retry: true,
  ...over,
})
const finished = (over: Record<string, unknown>): Record<string, unknown> => ({
  kind: 'finished',
  tone: 'ok',
  task_id: TASK(2),
  dept_id: 'web-design',
  dept_name: 'Web design',
  title: 'Landing page',
  status: 'done',
  text: 'Web design finished',
  since_s: 60,
  retry: false,
  ...over,
})
const NAMED_APPROVAL = {
  message_id: 9,
  session_id: 'cs_org',
  kind: 'approval',
  text: 'Add a new team, Pulse, to your org?',
  options: ['Add it', 'Not now'],
  change_id: 'chg-9',
  adds: [{ ref: 'a', name: 'Pulse' }],
  asked_at: '2026-12-04T09:00:00Z',
  waiting_s: 5,
  stale: false,
}

let net: Harness
let unboot: () => void

function Where(): null {
  const loc = useLocation()
  document.body.setAttribute('data-where', `${loc.pathname}${loc.search}`)
  return null
}
const where = (): string | null => document.body.getAttribute('data-where')

async function mount(needs: unknown[], heads: unknown[], extra: Record<string, unknown> = {}): Promise<void> {
  net = routeFetch({
    'GET /api/needs-you': needs,
    'GET /api/heads-up': heads,
    'GET /api/ops/attention': { quiet_hours: null, nudges_per_hour: 0 },
    'GET /api/limits': {},
    ...extra,
  })
  unboot = bootServed()
  vi.resetModules()
  const { AttentionScreen } = await import('../screens/AttentionScreen')
  render(
    <MemoryRouter initialEntries={['/attention']}>
      <Routes>
        <Route path="/attention" element={<AttentionScreen />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  net?.restore()
  unboot?.()
  vi.resetModules()
  document.body.removeAttribute('data-where')
})

describe('Attention: every way out goes to the right route', () => {
  it('"Open its chat" of a team-only row opens /team/web-design', async () => {
    await mount([], [problem({ project_id: null })])
    fireEvent.click(await screen.findByRole('button', { name: 'Open its chat' }))
    await waitFor(() => expect(where()).toBe('/team/web-design'))
  })

  it('"Open its chat" of a plan row opens /project/<plan id>', async () => {
    await mount([], [problem({ project_id: PLAN })])
    fireEvent.click(await screen.findByRole('button', { name: 'Open its chat' }))
    await waitFor(() => expect(where()).toBe(`/project/${PLAN}`))
  })

  it('"Open project" of a plan row opens /project/<plan id>', async () => {
    await mount([], [problem({ project_id: PLAN })])
    fireEvent.click(await screen.findByRole('button', { name: 'Open project' }))
    await waitFor(() => expect(where()).toBe(`/project/${PLAN}`))
  })

  it('"Open" of a finished plan row opens /project/<plan id>', async () => {
    await mount([], [finished({ project_id: PLAN })])
    fireEvent.click(await screen.findByRole('button', { name: 'Finished lately (1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(where()).toBe(`/project/${PLAN}`))
  })

  it('naming a project: ids_by_ref {a: "web-design"} opens /team/web-design', async () => {
    await mount([NAMED_APPROVAL], [], {
      'POST /api/chart/changes/chg-9/decision': { ids_by_ref: { a: 'web-design' } },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(where()).toBe('/team/web-design'))
    expect(net.calls().filter((c) => c.method === 'POST')).toEqual([
      { method: 'POST', url: '/api/chart/changes/chg-9/decision', body: { approve: true, names: { a: 'Pulse' } } },
    ])
  })

  it('"Open the project" after a file could not be added opens /team/web-design', async () => {
    await mount([NAMED_APPROVAL], [], {
      'POST /api/chart/changes/chg-9/decision': { ids_by_ref: { a: 'web-design' } },
      'POST /api/teams/web-design/files': () => errorEnvelope(413, 'too_big', 'Files can be up to 20 MB'),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    const picker = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(picker, { target: { files: [new File(['hi'], 'brief.md', { type: 'text/markdown' })] } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open the project' }))
    await waitFor(() => expect(where()).toBe('/team/web-design'))
  })

  it('naming a project: ids_by_ref {a: <plan id>} opens /project/<plan id>', async () => {
    await mount([NAMED_APPROVAL], [], {
      'POST /api/chart/changes/chg-9/decision': { ids_by_ref: { a: PLAN } },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Name it…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(where()).toBe(`/project/${PLAN}`))
  })
})
