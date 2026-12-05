import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { WaitingCards } from '../screens/project/WaitingCards'
import { StepList } from '../screens/project/StepList'
import { ProjectHeader } from '../screens/project/ProjectHeader'
import type { ProjectSnapshot } from '../api/project'

/* The project page's owner answers, clicked for real on the components themselves: the system-permission
 * card (Check again / Skip), a step's own engine question, a step's Stop button, and the header's
 * Pause / Continue / Stop everything. Each click must send the exact method + URL + body and then ask
 * the page to re-read ONCE. fetch is stubbed; nothing reaches a server and nothing starts or advances
 * a run. Every test names, in the comment above it, the one-line change that turns it red. */
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

interface Call {
  method: string
  url: string
  body: unknown
}
type Answer = (call: Call) => Response | undefined

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let calls: Call[] = []
let answer: Answer = () => undefined

beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    if (call.url === '/api/needs-you') return Promise.resolve(json(200, []))
    return Promise.resolve(answer(call) ?? json(500, { error: { code: 'internal', message: 'unexpected call in the test' } }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const PID = 'prj_abc123def456'

const SNAP: ProjectSnapshot = {
  project: { id: PID, title: 'Inbox digest agent', status: 'running', paused: false, failure_policy: 'stop_branch', decide_for_me: false, budget_usd: 20 },
  nodes: [
    { id: 'nd_000000000001', project_id: PID, role: 'planner', state: 'done' },
    { id: 'nd_000000000002', project_id: PID, role: 'worker', title: 'Read Gmail', state: 'done' },
    { id: 'nd_000000000003', project_id: PID, role: 'worker', title: 'Build the digest', state: 'running' },
  ],
  edges: [],
  caps: { plan: [{ ref: 'a1', dept: 'pulse' }] },
  spend: { usd: 1 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: '',
  last_message_seq: 0,
}

const SYSTEM_CARD = {
  type: 'system_permission',
  project_id: PID,
  approval_id: 'ap_0000000000b2',
  item: 'automation',
  label: 'Your computer must allow Sutra to control other apps.',
  steps: ['Open System Settings.'],
  options: ['check_again', 'skip'],
}
const QUESTION = { node_id: 'nd_000000000003', message_id: 42, text: 'Keep the old copy, or rewrite it?', options: ['Keep', 'Rewrite'] }

const writes = (): Call[] => calls.filter((c) => c.method !== 'GET')
/** The page re-read is asked for once the write ends; wait for it, then give a second one time to show up. */
async function reloadedOnce(reload: ReturnType<typeof vi.fn>): Promise<void> {
  await waitFor(() => expect(reload).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 30))
  expect(reload).toHaveBeenCalledTimes(1)
}

describe('the system-permission card', () => {
  // mutation: in the system card, use `systemSkip` for every option (drop the `o === 'skip'` ternary) -> the URL ends /skip, not /check
  it('Check again posts to the item’s check route with an empty body, then re-reads once', async () => {
    answer = () => json(200, SNAP)
    const reload = vi.fn()
    render(<WaitingCards projectId={PID} snapshot={{ ...SNAP, system_cards: [SYSTEM_CARD] }} reload={reload} />)

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toEqual({ method: 'POST', url: `/api/projects/${PID}/system/automation/check`, body: {} })
    await reloadedOnce(reload)
  })

  // mutation: in the system card, use `systemCheck` for every option -> the URL ends /check, not /skip
  it('Skip posts to the item’s skip route with an empty body, then re-reads once', async () => {
    answer = () => json(200, SNAP)
    const reload = vi.fn()
    render(<WaitingCards projectId={PID} snapshot={{ ...SNAP, system_cards: [SYSTEM_CARD] }} reload={reload} />)

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))

    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toEqual({ method: 'POST', url: `/api/projects/${PID}/system/automation/skip`, body: {} })
    await reloadedOnce(reload)
  })

  // mutation: delete `.filter(isSystemToken)` from the system card's options -> a third, "bogus" button is drawn
  it('draws only Check again and Skip: an option the card does not know is not a button', () => {
    render(
      <WaitingCards
        projectId={PID}
        snapshot={{ ...SNAP, system_cards: [{ ...SYSTEM_CARD, options: ['check_again', 'bogus', 'skip'] }] }}
        reload={vi.fn()}
      />,
    )
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Check again', 'Skip'])
    expect(buttons.every((b) => !(b as HTMLButtonElement).disabled)).toBe(true)
  })

  // mutation: change the fallback `[...SYSTEM_TOKENS]` to `[]` -> a card that names no options draws no button
  it('a card that names no options still offers both answers', () => {
    const { options: _none, ...bare } = SYSTEM_CARD
    render(<WaitingCards projectId={PID} snapshot={{ ...SNAP, system_cards: [bare] }} reload={vi.fn()} />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Check again', 'Skip'])
  })
})

describe('a step’s own engine question', () => {
  // mutation: send `option: i` instead of `i + 1` (0-based) -> the body is {option: 1} for "Rewrite"
  it('answering posts the 1-based option to the question’s route', async () => {
    answer = () => json(200, { delivered: 'x' })
    const reload = vi.fn()
    render(<WaitingCards projectId={PID} snapshot={{ ...SNAP, questions: [QUESTION] }} reload={reload} />)

    fireEvent.click(screen.getByRole('button', { name: 'Rewrite' }))

    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toEqual({ method: 'POST', url: `/api/projects/${PID}/questions/42/answer`, body: { option: 2 } })
  })

  // mutation: call reload() a second time in useControl's then-branch (the old `after?.()` + `reload()` pair) -> reload is called twice
  it('one answer causes ONE re-read of the project, not two', async () => {
    answer = () => json(200, { delivered: 'x' })
    const reload = vi.fn()
    render(<WaitingCards projectId={PID} snapshot={{ ...SNAP, questions: [QUESTION] }} reload={reload} />)

    fireEvent.click(screen.getByRole('button', { name: 'Keep' }))

    await reloadedOnce(reload)
  })

  // mutation: remove `reload()` from useControl's catch -> a question answered elsewhere leaves its card on screen (no re-read)
  it('a refused answer says the server’s words, brings the button back, and re-reads once so the card does not linger', async () => {
    answer = () => json(404, { error: { code: 'not_found', message: 'That question has been answered.' } })
    const reload = vi.fn()
    render(<WaitingCards projectId={PID} snapshot={{ ...SNAP, questions: [QUESTION] }} reload={reload} />)

    fireEvent.click(screen.getByRole('button', { name: 'Keep' }))

    expect(await screen.findByText('That question has been answered.')).toBeInTheDocument()
    await reloadedOnce(reload)
    expect(screen.getByRole('button', { name: 'Keep' })).toBeEnabled()
  })
})

describe('a step’s Stop button', () => {
  // mutation: stop the project (`stopProject(snapshot.project.id)`) instead of the step -> the URL is /api/projects/.../stop
  it('Stop this step posts to THAT step’s stop route, only while the step runs, and re-reads once', async () => {
    answer = () => json(200, { stopped: true })
    const reload = vi.fn()
    render(<StepList snapshot={SNAP} reload={reload} />)

    // the finished step has no Stop; the planner is not drawn
    expect(screen.getAllByRole('button', { name: 'Stop this step' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Stop this step' }))

    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toEqual({ method: 'POST', url: '/api/nodes/nd_000000000003/stop', body: {} })
    await reloadedOnce(reload)
  })
})

describe('the header’s project controls', () => {
  const header = (snapshot: ProjectSnapshot, reload: () => void): void => {
    render(
      <MemoryRouter>
        <ProjectHeader snapshot={snapshot} reload={reload} live="live" />
      </MemoryRouter>,
    )
  }

  // mutation: pass `!paused` as the resume flag in pauseProject(p.id, paused) -> Pause sends {resume: true}
  it('Pause posts {resume: false} to the project’s pause route, then re-reads once', async () => {
    answer = () => json(200, SNAP.project)
    const reload = vi.fn()
    header(SNAP, reload)
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toEqual({ method: 'POST', url: `/api/projects/${PID}/pause`, body: { resume: false } })
    await reloadedOnce(reload)
  })

  // mutation: the same `!paused` -> Continue sends {resume: false}
  it('Continue on a paused project posts {resume: true}', async () => {
    answer = () => json(200, SNAP.project)
    const reload = vi.fn()
    header({ ...SNAP, project: { ...SNAP.project, paused: true } }, reload)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toEqual({ method: 'POST', url: `/api/projects/${PID}/pause`, body: { resume: true } })
    await reloadedOnce(reload)
  })

  // mutation: make the Stop everything button call pauseProject (or a node stop) -> the URL is not /api/projects/<id>/stop
  it('Stop everything posts an empty body to the project’s stop route, then re-reads once', async () => {
    answer = () => json(200, { stopped: 2 })
    const reload = vi.fn()
    header(SNAP, reload)
    fireEvent.click(screen.getByRole('button', { name: 'Stop everything' }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toEqual({ method: 'POST', url: `/api/projects/${PID}/stop`, body: {} })
    await reloadedOnce(reload)
  })
})
