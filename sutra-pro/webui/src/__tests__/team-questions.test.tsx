/** D890: the questions the team asked each other: the Questions block of How it was made, a part's Questions row, and the team's log. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import fixture from '../test/fixtures/teamState.web-design.json'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'

const PART = { sec: 'report', name: 'Report script', doc: 'site', kind: 'writer', person: 'dev', st: 'doing', fixing: false, fixes: 0, workflows: ['W-2'] }
const state = (stream: unknown[] = []) => ({ ...fixture, studio: { schema: 'studio/1', parts: [PART], stream, qsec: null, done: 0, total: 1 } })
const ASKED = { id: 'Q-1', asked_by: 'W-2', to: 'W-1', question: 'Which file holds the rates?', answer: 'rates.json, in EUR.', answered_by: 'W-1', status: 'answered' }
const ROUTED = { id: 'Q-2', asked_by: 'W-3', to: 'adaptation', question: 'Which currency?', answer: null, answered_by: null, status: 'routed to Identity' }
const REFUSED = { id: 'Q-3', asked_by: 'W-3', to: 'W-9', question: 'Who are you?', answer: null, answered_by: null, status: 'refused' }
const BOARD = 'GET /api/board?dept=web-design'

let h: Harness | null = null
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
})
const mount = (routes: Record<string, unknown>, stream: unknown[] = []) => {
  h = routeFetch({
    'GET /api/departments/web-design': { id: 'web-design', name: 'sutra-pulse' },
    'GET /api/state?dept=web-design&since=0': state(stream),
    'GET /api/artifacts?dept=web-design': { deliverables: [], records: [] },
    ...routes,
  } as Parameters<typeof routeFetch>[0])
  render(
    <MemoryRouter initialEntries={['/team/web-design']}>
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}
const reads = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)
const open = async (): Promise<HTMLElement> => {
  const block = await screen.findByRole('region', { name: 'Questions' })
  fireEvent.click(within(block).getByRole('button', { name: /Questions/ }))
  return block
}
const texts = (root: HTMLElement): string[] => within(root).getAllByRole('listitem').map((li) => li.textContent ?? '')

describe('Questions in How it was made', () => {
  it('reads the board only when opened, and lists who asked whom, the answer, and where an unanswered one stands', async () => {
    mount({ [BOARD]: { schema: 'board/1', entries: [ASKED, ROUTED, REFUSED] } })
    await screen.findByRole('region', { name: 'Questions' })
    expect(reads()).not.toContain(BOARD)
    const block = await open()
    await within(block).findByText(/Which file holds the rates/)
    expect(texts(block)).toEqual([
      '✓Q-1 W-2 → W-1: Which file holds the rates?Rates.json, in EUR. (from W-1)',
      '•Q-2 W-3 → Adaptation: Which currency?Passed to Identity, who answers it or asks you.',
      '✗Q-3 W-3 → W-9: Who are you?Not asked: the question was turned down.',
    ])
  })

  it('says when nobody asked, and offers Retry when the board could not be read', async () => {
    let n = 0
    mount({ [BOARD]: () => (n++ === 0 ? errorEnvelope(500, 'internal', 'no') : { schema: 'board/1', entries: [] }) })
    const block = await open()
    fireEvent.click(await within(block).findByRole('button', { name: 'Retry' }))
    expect(await within(block).findByText(/^(Nobody has asked anything yet|No questions were recorded in this run)\.$/)).toBeInTheDocument()
  })
})

describe('a part’s own questions', () => {
  const RECORD = 'GET /api/record?dept=web-design&sec=report'
  const drawer = async (): Promise<HTMLElement> => {
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Report script/ }))
    const d = await screen.findByRole('dialog', { name: 'Report script' })
    await within(d).findByText('Make the report.')
    return d
  }

  it('the panel has a Questions row with the answer', async () => {
    mount({ [RECORD]: { goal: 'Make the report.', history: [], questions: [ASKED] } })
    const d = await drawer()
    const row = within(d).getByRole('heading', { name: 'Questions' }).parentElement as HTMLElement
    expect(texts(row)).toEqual(['✓Q-1 W-2 → W-1: Which file holds the rates?Rates.json, in EUR. (from W-1)'])
  })

  it('no row when nothing was asked, or the server is older', async () => {
    mount({ [RECORD]: { goal: 'Make the report.', history: [] } })
    const d = await drawer()
    await waitFor(() => expect(within(d).queryByRole('heading', { name: 'Questions' })).toBeNull())
  })
})

describe('the team’s log', () => {
  it('shows a question and its answer as lines of the log', async () => {
    mount({}, [
      { id: 1, t: '09:00', who: 'dev', text: 'sent a question to rates module.' },
      { id: 2, t: '09:01', who: 'mira', text: 'answered a question from report script.' },
    ])
    const log = await screen.findByRole('region', { name: 'What the team did' })
    expect(log).toHaveTextContent('Dev sent a question to rates module.')
    expect(log).toHaveTextContent('Mira answered a question from report script.')
  })
})
