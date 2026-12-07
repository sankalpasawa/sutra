import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { TaskOut } from '../api/sessionFeed'
import { scoreText, toneOf, verdictWord } from '../screens/project/AuditScores'
import { MadeFiles } from '../screens/project/MadeFiles'
import type { StepRun } from '../screens/project/StepAgents'
import { StepStory } from '../screens/project/StepStory'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import { docReads } from '../test/fixtures/teamNeighbours'
import type { Harness, RouteTable } from '../test/liveHarness'

/* What the judge and Audit scored, drawn from `GET /api/audit-scores` (D569): a step's plan score as a meter with its exact number and the gate marked, each
 * workflow's own score and verdict in a disclosure that starts closed, and a result chip with Audit's own word on each made file. A value the server did not
 * send is not drawn: a score that is null says "Not scored", a file with no result has no chip. Every URL is matched exactly. */

vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

const DEPT = 'd_1'
const RUN = 'r_1'
const SCORES = `GET /api/audit-scores?dept=${DEPT}&run=${RUN}`
const STORY = `GET /api/state?dept=${DEPT}&since=0&run=${RUN}`
const LIBRARY = `GET /api/run-templates?dept=${DEPT}&run=${RUN}`
const MADE = `GET /api/artifacts?dept=${DEPT}&run=${RUN}`

const item = (n: number, verdict = 'PASS', passed: boolean | null = true) => ({ item: n, verdict, passed })
const step = (ref: string, name: string, score: number | null, items: Array<ReturnType<typeof item>>, verdict?: string | null, verdictPassed?: boolean | null) => ({
  ref,
  name,
  score,
  passed: score === null ? null : score >= 0.8,
  verdict: verdict === undefined ? (items[0]?.verdict ?? null) : verdict,
  verdict_passed: verdictPassed === undefined ? (items[0]?.passed ?? null) : verdictPassed,
  items,
})

/** A run the judge marked 0.55 and Audit judged unevenly: W-4 failed item 3, W-5 passed with a warning, W-6 was never scored. */
const BODY = {
  workflow: { score: 0.55, gate: 0.8, passed: false },
  steps: [
    step('W-3', 'Write the product requirements', 0.95, [item(1), item(2)]),
    step('W-4', 'Build the sorting', 0.62, [item(3, 'NEEDS_REVISION', false)]),
    step('W-5', 'Send it on Slack', 0.81, [item(4, 'PASS_WITH_WARNING', true)]),
    step('W-6', 'Digest builder', null, []),
  ],
  files: [
    { path: 'prd.md', result: 'PASS', passed: true, items: [1, 2] },
    { path: 'agent.py', result: 'NEEDS_REVISION', passed: false, items: [3] },
    { path: 'notes.md', result: 'PASS_WITH_WARNING', passed: true, items: [4] },
    { path: 'digest.csv', result: null, passed: null, items: [] },
  ],
}
const NOTHING = { workflow: { score: null, gate: 0.8, passed: null }, steps: [], files: [] }
const FILES = {
  deliverables: [
    { name: 'Product requirements', file: 'prd.md', form: 'document', workflows: ['W-3'], version: 2 },
    { name: 'Agent', file: 'agent.py', form: 'data', workflows: ['W-4'], version: null },
    { name: 'Notes', file: 'notes.md', form: 'document', workflows: ['W-5'], version: null },
    { name: 'Digest', file: 'digest.csv', form: 'data', workflows: [], version: null },
  ],
  records: [],
}

const RUNNING: StepRun = {
  task: { id: 't_1', dept_id: DEPT } as unknown as TaskOut,
  dept: DEPT,
  run: RUN,
  agents: [],
}

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  vi.restoreAllMocks()
  expect(missed).toEqual([])
  expect(said).toEqual([])
})

function story(table: RouteTable = {}): void {
  h = routeFetch({ ...docReads(DEPT, RUN), [STORY]: { status: 'saved', chat: [] }, [LIBRARY]: { decisions: [] }, [MADE]: FILES, [SCORES]: BODY, ...table })
  render(<StepStory run={RUNNING} onPick={() => {}} />)
}
const score = async (): Promise<HTMLElement> => {
  const heading = await screen.findByRole('heading', { name: 'Score' })
  return heading.parentElement as HTMLElement
}

describe('the pure words', () => {
  it('shows a score with two decimals, as the engine rounds it', () => {
    expect([0.95, 0.62, 0.8, 0, 1, 0.5].map(scoreText)).toEqual(['0.95', '0.62', '0.80', '0.00', '1.00', '0.50'])
  })
  it('writes Audit’s verdict with a capital first letter and spaces, letter for letter', () => {
    expect(['PASS', 'PASS_WITH_WARNING', 'NEEDS_REVISION', 'BLOCKED_BY_EVIDENCE', 'TO_BE_CONFIRMED'].map(verdictWord)).toEqual([
      'Pass',
      'Pass with warning',
      'Needs revision',
      'Blocked by evidence',
      'To be confirmed',
    ])
  })
  it('colours a verdict by Audit’s own pass flag, never by the word: a failure is bad, a pass ok, a pass with a warning warn, no flag none', () => {
    expect([toneOf('PASS', true), toneOf('PASS_WITH_WARNING', true), toneOf('NEEDS_REVISION', false), toneOf('TO_BE_CONFIRMED', null), toneOf('PASS', false), toneOf('NEEDS_REVISION', true)]).toEqual([
      'ok',
      'warn',
      'bad',
      'none',
      'bad',
      'ok',
    ])
  })
})

describe('a step’s score in its story', () => {
  it('is a meter with its exact number and the gate marked, read by its exact URL', async () => {
    story()
    const box = await score()
    const meter = await within(box).findByRole('meter', { name: 'Plan score' })
    expect(meter).toHaveAttribute('aria-valuenow', '0.55')
    expect(meter).toHaveAttribute('aria-valuemin', '0')
    expect(meter).toHaveAttribute('aria-valuemax', '1')
    expect(meter).toHaveAttribute('aria-valuetext', '0.55, below the gate of 0.80')
    expect(within(box).getByText('0.55')).toBeInTheDocument()
    expect(meter.querySelector('.aud-fill')).toHaveStyle({ width: '55%' })
    const gate = meter.querySelector('.aud-gate') as HTMLElement
    expect(gate).toHaveStyle({ left: '80%' })
    expect(gate).toHaveAttribute('title', 'Gate 0.80')
    expect(within(box).getByText('Below the pass line of 0.80')).toBeInTheDocument()
    await waitFor(() => expect(h!.calls().filter((c) => c.url.startsWith('/api/audit-scores'))).toEqual([{ method: 'GET', url: `/api/audit-scores?dept=${DEPT}&run=${RUN}` }]))
  })

  it('says a score that passes passes: at the gate is a pass, and the bar is not marked red', async () => {
    story({ [SCORES]: { ...BODY, workflow: { score: 0.8, gate: 0.8, passed: true } } })
    const box = await score()
    const meter = await within(box).findByRole('meter', { name: 'Plan score' })
    expect(meter).toHaveAttribute('aria-valuetext', '0.80, at or above the gate of 0.80')
    expect(meter.closest('.aud-meter')).toHaveAttribute('data-state', 'above')
    expect(within(box).getByText('Pass is 0.80')).toBeInTheDocument()
  })

  it('a real zero is a score: it reads 0.00 with an empty bar, not "Not scored"', async () => {
    story({ [SCORES]: { ...BODY, workflow: { score: 0, gate: 0.8, passed: false }, steps: [] } })
    const box = await score()
    const meter = await within(box).findByRole('meter', { name: 'Plan score' })
    expect(within(box).getByText('0.00')).toBeInTheDocument()
    expect(meter.querySelector('.aud-fill')).toHaveStyle({ width: '0%' })
    expect(within(box).queryByText(/Not scored/)).toBeNull()
  })

  it('a step the judge scored nothing for says "Not scored" and draws no meter and no number', async () => {
    story({ [SCORES]: NOTHING })
    const box = await score()
    expect(await within(box).findByText('Not scored: the judge wrote no score for this step.')).toBeInTheDocument()
    expect(within(box).queryByRole('meter')).toBeNull()
    expect(box.textContent).not.toMatch(/\d\.\d\d/)
    expect(within(box).queryByRole('button', { name: /Each workflow/ })).toBeNull()
  })

  it('draws no number the server did not return, though a step has none: its row says "Not scored" and the run’s score is not its score', async () => {
    story()
    const box = await score()
    fireEvent.click(await within(box).findByRole('button', { name: /Each workflow/ }))
    const row = (await within(box).findByText('Digest builder')).closest('li') as HTMLElement
    expect(within(row).getByText('Not scored')).toBeInTheDocument()
    expect(within(row).queryByRole('meter')).toBeNull()
    const sent = new Set(['0.55', '0.80', '0.95', '0.62', '0.81'])
    const drawn = new Set(box.textContent!.match(/\d\.\d\d/g))
    expect([...drawn].filter((n) => !sent.has(n))).toEqual([])
    expect([...drawn].sort()).toEqual(['0.55', '0.62', '0.80', '0.81', '0.95'])
  })

  it('lists the workflows in a disclosure that starts closed, each with its own score, the items it covers and Audit’s word', async () => {
    story()
    const box = await score()
    const toggle = await within(box).findByRole('button', { name: /Each workflow/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveTextContent('4')
    expect(within(box).queryByText('Build the sorting')).toBeNull()
    fireEvent.click(toggle)
    const rows = (await within(box).findAllByRole('listitem')).filter((li) => li.classList.contains('aud-row'))
    expect(rows.map((r) => r.querySelector('.aud-ref')!.textContent)).toEqual(['W-3', 'W-4', 'W-5', 'W-6'])
    const w3 = rows[0]
    expect(within(w3).getByRole('meter', { name: 'W-3 score' })).toHaveAttribute('aria-valuenow', '0.95')
    expect(within(w3).getByText('Items 1, 2')).toBeInTheDocument()
    expect(within(w3).getByText('Pass')).toHaveAttribute('data-tone', 'ok')
    const w4 = rows[1]
    expect(within(w4).getByRole('meter', { name: 'W-4 score' })).toHaveAttribute('aria-valuetext', '0.62, below the gate of 0.80')
    expect(within(w4).getByText('Item 3')).toBeInTheDocument()
    expect(within(w4).getByText('Needs revision')).toHaveAttribute('data-tone', 'bad')
    expect(within(w4).getByText('Needs revision')).toHaveAttribute('data-verdict', 'NEEDS_REVISION')
    expect(within(rows[2]).getByText('Pass with warning')).toHaveAttribute('data-tone', 'warn')
    expect(rows[3].querySelector('.aud-chip')).toBeNull()
  })

  it('pages the workflows 12 to a page', async () => {
    const many = { ...BODY, steps: Array.from({ length: 14 }, (_, i) => step(`W-${i + 1}`, `Workflow ${i + 1}`, 0.9, [])) }
    story({ [SCORES]: many })
    const box = await score()
    fireEvent.click(await within(box).findByRole('button', { name: /Each workflow/ }))
    await within(box).findByText('Workflow 1')
    expect(box.querySelectorAll('.aud-row')).toHaveLength(12)
    fireEvent.click(within(box).getByRole('button', { name: /^Next/ }))
    await waitFor(() => expect(box.querySelectorAll('.aud-row')).toHaveLength(2))
    expect(within(box).getByText('Workflow 14')).toBeInTheDocument()
  })

  it('says so when the scores cannot be read, and the rest of the story is still there', async () => {
    story({ [SCORES]: () => errorEnvelope(500, 'internal', 'the run folder is gone') })
    const box = await score()
    expect(await within(box).findByRole('alert')).toHaveTextContent('the run folder is gone')
    expect(await screen.findByText('It used nothing from the library.')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Open Product requirements|Product requirements/ })).toBeInTheDocument()
    expect(screen.queryByText('PASS')).toBeNull()
    expect(document.querySelector('.aud-chip')).toBeNull()
  })
})

describe('a made file’s result', () => {
  it('is a chip with Audit’s own word on each file of a step that Audit judged, and none on a file it did not', async () => {
    story()
    const prd = await screen.findByRole('button', { name: /Product requirements/ })
    expect(within(prd).getByText('Pass')).toHaveAttribute('data-tone', 'ok')
    expect(within(prd).getByText('Pass')).toHaveAttribute('title', 'Audit: PASS (items 1, 2)')
    expect(within(screen.getByRole('button', { name: /Agent/ })).getByText('Needs revision')).toHaveAttribute('data-tone', 'bad')
    expect(within(screen.getByRole('button', { name: /Notes/ })).getByText('Pass with warning')).toHaveAttribute('data-tone', 'warn')
    expect(screen.getByRole('button', { name: /Digest/ }).querySelector('.aud-chip')).toBeNull()
  })

  it('is matched by the file’s exact path: a file the scores name differently has no chip', async () => {
    story({ [SCORES]: { ...BODY, files: [{ path: 'prd.md.bak', result: 'PASS', passed: true, items: [1] }, { path: 'PRD.md', result: 'PASS', passed: true, items: [1] }] } })
    await screen.findByRole('button', { name: /Product requirements/ })
    await waitFor(() => expect(h!.calls().some((c) => c.url.startsWith('/api/audit-scores'))).toBe(true))
    expect(document.querySelector('.aud-chip')).toBeNull()
  })

  it('is on the bar of the file when it is opened in the viewer', async () => {
    story({ [`GET /api/artifact?name=agent.py&dept=${DEPT}&run=${RUN}`]: () => new Response('print("made up")', { headers: { 'Content-Type': 'text/plain' } }) })
    fireEvent.click(await screen.findByRole('button', { name: /Agent/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Agent' })
    expect(within(dialog).getByText('Needs revision')).toHaveAttribute('data-tone', 'bad')
    expect(within(dialog).getByText('Needs revision')).toHaveAttribute('title', 'Audit: NEEDS_REVISION (item 3)')
  })

  it('is on each row of "What the team made" on the Files tab, and the dialog of a file with none has none', async () => {
    h = routeFetch({ ...docReads(DEPT), [`GET /api/artifacts?dept=${DEPT}`]: FILES, [`GET /api/audit-scores?dept=${DEPT}`]: BODY })
    render(<MadeFiles dept={DEPT} />)
    fireEvent.click(await screen.findByRole('button', { name: /What the team made/ }))
    const row = async (name: string): Promise<HTMLElement> => screen.findByRole('button', { name: `Open ${name}` })
    expect(within(await row('Product requirements')).getByText('Pass')).toHaveAttribute('data-tone', 'ok')
    expect(within(await row('Agent')).getByText('Needs revision')).toHaveAttribute('data-tone', 'bad')
    expect(within(await row('Notes')).getByText('Pass with warning')).toHaveAttribute('data-tone', 'warn')
    expect((await row('Digest')).querySelector('.aud-chip')).toBeNull()
    expect(h.calls().filter((c) => c.url.startsWith('/api/audit-scores'))).toEqual([{ method: 'GET', url: `/api/audit-scores?dept=${DEPT}` }])
  })

  it('draws no chip and no score for a team with nothing scored, and says nothing about it', async () => {
    h = routeFetch({ ...docReads(DEPT), [`GET /api/artifacts?dept=${DEPT}`]: FILES, [`GET /api/audit-scores?dept=${DEPT}`]: NOTHING })
    render(<MadeFiles dept={DEPT} />)
    fireEvent.click(await screen.findByRole('button', { name: /What the team made/ }))
    await screen.findByRole('button', { name: 'Open Agent' })
    await waitFor(() => expect(h!.calls().some((c) => c.url.startsWith('/api/audit-scores'))).toBe(true))
    expect(document.querySelector('.aud-chip')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says so when the Files tab’s scores cannot be read, and the files are still listed', async () => {
    h = routeFetch({ ...docReads(DEPT), [`GET /api/artifacts?dept=${DEPT}`]: FILES, [`GET /api/audit-scores?dept=${DEPT}`]: () => errorEnvelope(500, 'internal', 'the scores are gone') })
    render(<MadeFiles dept={DEPT} />)
    fireEvent.click(await screen.findByRole('button', { name: /What the team made/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('the scores are gone')
    expect(screen.getByRole('button', { name: 'Open Agent' })).toBeInTheDocument()
    expect(document.querySelector('.aud-chip')).toBeNull()
  })
})
