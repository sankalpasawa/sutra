/** A run at its budget asks for more money. The option that goes on carries the suggested amount as the engine's "[adds $Z]" mark; the owner may give
 *  another amount, and the answer goes out in the words the engine reads back. Every write is stubbed. */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { optionLabel, raiseAnswer, raiseFromText, raiseStopped } from '../api/attention'
import { AttentionScreen } from '../screens/AttentionScreen'

/* ------------------------------ the pure parts ----------------------------- */

describe('raiseFromText / raiseStopped / raiseAnswer / optionLabel', () => {
  const ASKED =
    'This run has used $18 of $20 (API price). Add $10? So far: $20 approved.\n' +
    '   Option 1: Raise budget by $10 and keep going. Or type your own amount [adds $10]\n' +
    '   Option 2: Stop here'

  it('reads the suggested dollars out of the question’s "[adds $Z]" tail', () => {
    expect(raiseFromText(ASKED)).toBe(10)
    expect(raiseFromText('Option 1: keep going [adds $12.50]')).toBe(12.5)
    expect(raiseFromText('Option 1: keep going [adds $1,250]')).toBe(1250)
  })

  it('is null for a question that is not about money (so no dollar box is drawn)', () => {
    expect(raiseFromText('What headline should the hero use?')).toBeNull()
    expect(raiseFromText('Option 1: keep going [adds 400 work credits]')).toBeNull()
    expect(raiseFromText('')).toBeNull()
  })

  it('knows a run stopped at its budget, which changes the button’s words', () => {
    expect(raiseStopped(ASKED)).toBe(true)
    expect(raiseStopped('This run has used $18 of $20. Add $10? [adds $10]')).toBe(false)
  })

  it('sends the words code reads back (j2.py:108 USD_RAISE_TEXT)', () => {
    expect(raiseAnswer(25)).toBe('Add $25 and keep going')
    expect(raiseAnswer(12.5)).toBe('Add $12.5 and keep going')
    // the regex the engine parses the card's raise with
    expect(/\s*add \$[\d,]+(?:\.\d{1,2})?(?: and keep going)?\.?\s*/i.test(raiseAnswer(25))).toBe(true)
  })

  it('keeps the engine’s "[adds $Z]" bookkeeping out of the option the owner reads', () => {
    expect(optionLabel('Raise budget by $10 and keep going. Or type your own amount [adds $10]')).toBe(
      'Raise budget by $10 and keep going. Or type your own amount',
    )
    expect(optionLabel('Stop here')).toBe('Stop here')
  })
})

/* --------------------------- the card in the app --------------------------- */

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const budgetQuestion = (text: string) => ({
  message_id: 48,
  session_id: 'cs_dept_sorting',
  kind: 'question',
  dept_id: 'sorting',
  dept_name: 'Sorting',
  text,
  options: ['Raise budget by $10 and keep going. Or type your own amount [adds $10]', 'Stop here'],
  asked_at: '2026-12-04T08:55:00Z',
  waiting_s: 600,
  stale: false,
})

const STOPPED =
  'This run has used $20 of $20 (API price).\n' +
  '   Option 1: Raise budget by $10 and keep going. Or type your own amount [adds $10]\n' +
  '   Option 2: Stop here'
const OVER =
  'This run has used $18 of $20 (API price). Add $10? So far: $20 approved.\n' +
  '   Option 1: Keep going. Or type your own amount [adds $10]\n' +
  '   Option 2: Stop here'

describe('the dollar raise on a needs-you card (served app)', () => {
  let calls: Array<{ method: string; url: string; body: unknown }> = []

  function stub(needs: unknown[]): void {
    calls = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/api/needs-you') return Promise.resolve(json(200, needs))
      if (url === '/api/heads-up') return Promise.resolve(json(200, []))
      if (url === '/api/ops/attention') return Promise.resolve(json(200, { quiet_hours: null, nudges_per_hour: 0 }))
      if ((init.method ?? 'GET') === 'POST') return Promise.resolve(json(200, {}))
      return Promise.resolve(json(500, { error: { code: 'internal', message: 'unexpected call' } }))
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  const renderScreen = (): void => {
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
  }
  const posts = () => calls.filter((c) => c.method === 'POST')

  const other = async (): Promise<HTMLElement> => {
    fireEvent.click(await screen.findByRole('radio', { name: /Add another amount/ }))
    return screen.getByRole('textbox', { name: 'Dollars to add (API price)' })
  }
  const answer = (): void => void fireEvent.click(screen.getByRole('button', { name: 'Answer' }))

  it('the Budget Manager asks, and says when the work already stopped for it', async () => {
    stub([budgetQuestion(STOPPED)])
    renderScreen()
    expect(await screen.findByText('The Budget Manager stopped the work for this.')).toBeInTheDocument()
    expect(screen.queryByText(/\[adds/)).not.toBeInTheDocument()
  })

  it('posts the amount of the owner in the words the engine reads', async () => {
    stub([budgetQuestion(OVER)])
    renderScreen()
    fireEvent.change(await other(), { target: { value: '25' } })
    answer()
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0]).toEqual({ method: 'POST', url: '/api/chats/cs_dept_sorting/messages', body: { text: 'Add $25 and keep going', answers: 48 } })
  })

  it('Enter in the box of the amount sends it, or says why it is none, as the button does', async () => {
    stub([budgetQuestion(OVER)])
    renderScreen()
    const box = await other()
    fireEvent.change(box, { target: { value: 'lots' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByText('An amount from $1 to $10,000.')).toBeInTheDocument()
    fireEvent.change(box, { target: { value: '25' } })
    fireEvent.keyDown(box, { key: 'Enter', repeat: true })
    expect(posts()).toHaveLength(0)
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({ text: 'Add $25 and keep going', answers: 48 })
  })

  it('takes the suggested amount as one of the options', async () => {
    stub([budgetQuestion(OVER)])
    renderScreen()
    fireEvent.click((await screen.findAllByRole('radio'))[0])
    answer()
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({ text: 'Option 1', answers: 48 })
  })

  it('sends nothing for an amount that is not dollars or is too large, and marks the box', async () => {
    stub([budgetQuestion(OVER)])
    renderScreen()
    const box = await other()
    for (const value of ['lots', '20000']) {
      fireEvent.change(box, { target: { value } })
      answer()
      expect(posts()).toHaveLength(0)
      expect(box).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByText('An amount from $1 to $10,000.')).toBeInTheDocument()
    }
  })

  it('draws no dollar box on a question that is not about money', async () => {
    stub([
      {
        message_id: 51,
        session_id: 'cs_dept_landing',
        kind: 'question',
        dept_id: 'landing',
        dept_name: 'Landing page',
        text: 'What headline should the hero use?',
        options: [],
        asked_at: '',
        waiting_s: 10,
        stale: false,
      },
    ])
    renderScreen()
    await screen.findByRole('heading', { name: 'What headline should the hero use?' })
    expect(screen.queryByRole('radio', { name: /amount/ })).not.toBeInTheDocument()
  })
})
