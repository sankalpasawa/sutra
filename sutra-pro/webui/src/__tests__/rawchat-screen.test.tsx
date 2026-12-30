/** Raw chat as served: the list of calls, one call word for word, an agent that writes now, and every state before there is a list. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ENTRY, WEB, asked, callRow, calls, callsPage, callsUrl, closeRaw, fullCall, heads, openRaw, pane, where } from '../test/openRaw'
import { errorEnvelope } from '../test/liveHarness'
import { page } from '../test/sessionKit'

afterEach(closeRaw)
const tab = (name: RegExp): HTMLElement => within(pane()).getByRole('tab', { name })
const opened = async (n: number): Promise<void> => void (await screen.findByRole('heading', { level: 2, name: `Answer ${n}` }))

describe('the list', () => {
  it('says how many calls there are and what they cost, and gives each one its caller, its model and its price', async () => {
    await openRaw(WEB, ENTRY)
    expect(await screen.findByText('2 calls in this run, $1.50 at API prices.')).toBeInTheDocument()
    const row = within(within(calls()).getByTitle('Answer 2'))
    expect(row.getByText('Reviewer')).toBeInTheDocument()
    expect(row.getByText('10:14')).toBeInTheDocument()
    expect(row.getByText('Sonnet 5.6 1k $0.02')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/\bidentity\b|\baudit\b/)
  })
})

describe('one call', () => {
  it('shows the reply first, and the prompt, the standing instructions and what the app read each behind its name', async () => {
    const h = await openRaw({ ...WEB, 'GET /api/call?dept=web&run=r1&id=1': fullCall(1, { reason: 'The brief was clear.', step: 6, cycle: 2 }) }, ENTRY)
    fireEvent.click(await within(await screen.findByRole('navigation', { name: 'The calls' })).findByTitle('Answer 1'))
    await opened(1)
    expect(screen.getByRole('region', { name: 'Reply' })).toHaveTextContent('{"say": "Answer 1", "next": "Adaptation"}')
    expect(within(pane()).getByText(/1,200 tokens read, 90 written, 2 s/)).toBeInTheDocument()
    expect(within(pane()).getByText('Sonnet 5.6, $0.02, Call 1, step 6.2')).toBeInTheDocument()
    expect(within(pane()).getByText('The app could read this reply.')).toBeInTheDocument()
    fireEvent.click(tab(/^Prompt/))
    expect(screen.getByRole('region', { name: 'Prompt' })).toHaveTextContent('Ask for the next step')
    fireEvent.click(tab(/^Standing instructions/))
    expect(screen.getByRole('region', { name: 'Standing instructions' })).toHaveTextContent('You are the chief of staff.')
    fireEvent.click(tab(/^What the app read/))
    expect(screen.getByRole('region', { name: 'What the app read' })).toHaveTextContent('"next": "Adaptation"')
    expect(within(pane()).getByText('The brief was clear.')).toBeInTheDocument()
    expect(asked(h, '/api/call?').at(-1)).toBe('GET /api/call?dept=web&run=r1&id=1')
  })

  it('copies the part that is open exactly as it was sent, and the command that opens its session in the folder it really is in', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }))
    try {
      let kept: unknown = { cwd: '/runs/r1/agents/audit', session_id: 'abc' }
      const session = 'GET /api/chats/cs_audit/transcript?call=2&limit=1'
      await openRaw(
        {
          ...WEB,
          'GET /api/call?dept=web&run=r1&id=2': fullCall(2, { fn: 'audit', prompt: 'one\n  two\n', tools: { session: 'abc', cwd: 'agents/audit' } }),
          'GET /api/teams/web/agents?run=r1': [{ agent: 'audit', session_id: 'cs_audit' }],
          [session]: () => page({ session_id: 'cs_audit', resume: kept as never }),
        },
        ENTRY,
      )
      await opened(2)
      fireEvent.click(tab(/^Prompt/))
      fireEvent.click(within(pane()).getByRole('button', { name: 'Copy' }))
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('one\n  two\n'))
      fireEvent.click(within(pane()).getByRole('button', { name: 'Open in Claude Code' }))
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('cd /runs/r1/agents/audit && claude --resume abc'))
      expect(await screen.findByText('The command is copied. Paste it in a terminal.')).toBeInTheDocument()
      kept = null
      fireEvent.click(within(pane()).getByRole('button', { name: 'Open in Claude Code' }))
      expect(await screen.findByText('This session is not on this computer any more.')).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('marks the words that were looked for, opens the part that has them, and counts them', async () => {
    await openRaw({ ...WEB, [callsUrl('&q=chief')]: callsPage([callRow(1)], { total: 2, matched: 1 }) }, `${ENTRY}&q=chief`)
    await opened(1)
    const text = screen.getByRole('region', { name: 'Standing instructions' })
    expect(within(text).getByText('chief').tagName).toBe('MARK')
    expect(within(pane()).getByRole('status')).toHaveTextContent('“chief” once')
  })

  it('a reply that is only text, and a call without a reply, say so', async () => {
    await openRaw({ ...WEB, 'GET /api/call?dept=web&run=r1&id=2': fullCall(2, { raw: 'Plain words.', reply: null }), 'GET /api/call?dept=web&run=r1&id=1': fullCall(1, { raw: '', reply: null }) }, ENTRY)
    await screen.findByText('The app took this reply as plain text.')
    fireEvent.click(tab(/^What the app read/))
    expect(within(pane()).getByRole('heading', { name: /read no fields out of it/ })).toBeInTheDocument()
    fireEvent.click(within(calls()).getByTitle('Answer 1'))
    expect(await screen.findByText('No reply came back.')).toBeInTheDocument()
  })

  it('a call that the run does not have says so, and a failed read is tried again', async () => {
    let broken = true
    await openRaw({ ...WEB, 'GET /api/call?dept=web&run=r1&id=99': () => errorEnvelope(404, 'not_found', 'no'), 'GET /api/call?dept=web&run=r1&id=2': () => (broken ? errorEnvelope(500, 'boom', 'no') : fullCall(2)) }, `${ENTRY}&call=99`)
    expect(await screen.findByRole('heading', { name: 'This call is not in this run' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show the newest one' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This call could not be read')
    broken = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await opened(2)
  })

  it('leads back to the list, which takes the whole window when it is narrow', async () => {
    await openRaw(WEB, `${ENTRY}&call=1`)
    await opened(1)
    fireEvent.click(within(pane()).getByLabelText('All calls'))
    expect(where()).toBe(ENTRY)
  })
})

describe('an agent that writes now', () => {
  const live = { ...WEB, [callsUrl()]: callsPage([callRow(1)], { live: true }), 'GET /api/agent-live?dept=web&run=r1': { at: 1, agents: { audit: { call: 7, text: 'First line\nI look at the second page', tool: 'Read', tools: 1 } } } }

  it('stands on top of the list, and opens with what it has written so far', async () => {
    await openRaw(live, ENTRY)
    await waitFor(() => expect(heads()).toEqual(['I look at the second page', 'Answer 1']), { timeout: 4000 })
    fireEvent.click(within(calls()).getByTitle('I look at the second page'))
    expect(await screen.findByRole('heading', { name: 'Reviewer writes' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'The reply so far' })).toHaveTextContent('First line')
    expect(within(pane()).getByText('It writes, and uses Read now.')).toBeInTheDocument()
    expect(where()).toBe(`${ENTRY}&call=live%3Aaudit`)
  }, 10_000)

  it('that has finished since says where its answer is', async () => {
    await openRaw(WEB, `${ENTRY}&call=live:audit`)
    expect(await screen.findByRole('heading', { name: 'Reviewer has finished this answer' })).toBeInTheDocument()
    fireEvent.click(within(pane()).getByRole('button', { name: 'Show the newest call' }))
    await opened(2)
  })
})

it('one lost answer of a run at work says so, keeps the list, and is made good by itself', async () => {
  let n = 0
  const table = { ...WEB, [callsUrl()]: () => (++n === 2 ? errorEnvelope(500, 'boom', 'no') : callsPage([callRow(n), callRow(1)].slice(n === 1 ? 1 : 0), { live: n < 3 })), 'GET /api/agent-live?dept=web&run=r1': { at: 1, agents: {} }, 'GET /api/call?dept=web&run=r1&id=3': fullCall(3) }
  await openRaw(table, ENTRY)
  expect(await screen.findByText(/The list could not be read again/, {}, { timeout: 4000 })).toBeInTheDocument()
  expect(heads()).toEqual(['Answer 1'])
  await waitFor(() => expect(heads()).toEqual(['Answer 3', 'Answer 1']), { timeout: 4000 })
  expect(screen.queryByText(/could not be read again/)).toBeNull()
}, 12_000)

it('a run that has ended is read once, and nobody is asked who writes', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const h = await openRaw(WEB, ENTRY)
    await opened(2)
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)))
    expect(asked(h, '/api/calls')).toHaveLength(1)
    expect(asked(h, '/api/agent-live')).toEqual([])
  } finally {
    vi.useRealTimers()
  }
})

describe('before there is a list', () => {
  const wait = (): Promise<never> => new Promise(() => undefined)

  it('while the projects load it does not say that there are none', async () => {
    await openRaw({ ...WEB, 'GET /api/departments': wait }, ENTRY)
    expect(screen.getByRole('status', { name: 'Loading the projects' })).toBeInTheDocument()
    expect(screen.queryByText(/Nothing was said/)).toBeNull()
  })

  it('no team yet: one thing to do', async () => {
    await openRaw({ 'GET /api/departments': [] }, '/raw')
    expect(await screen.findByRole('heading', { name: 'Nothing was said yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ask for something' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('a team that has not run says so', async () => {
    await openRaw({ ...WEB, 'GET /api/runlist?dept=web': { live: '', runs: [] }, [callsUrl('', { run: '' })]: callsPage([], { run: '', usd: 0, fns: [] }) }, '/raw?team=web')
    expect(await screen.findByText('This project has not run.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Run' })).toBeDisabled()
  })

  it('projects or calls that cannot be read say so, and are read again', async () => {
    let broken = true
    await openRaw({ ...WEB, [callsUrl()]: () => (broken ? errorEnvelope(500, 'boom', 'no') : callsPage([callRow(1)])) }, ENTRY)
    expect(await screen.findByRole('alert')).toHaveTextContent('The calls could not be read')
    broken = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(heads()).toEqual(['Answer 1']))
  })

  it('the runs that cannot be read say so, and the calls stay', async () => {
    let broken = true
    await openRaw({ ...WEB, 'GET /api/runlist?dept=web': () => (broken ? errorEnvelope(500, 'boom', 'no') : { live: '', runs: [{ id: 'r1', title: 'Launch', status: 'done', when: '' }] }) }, ENTRY)
    expect(await screen.findByText(/The other runs could not be read/)).toBeInTheDocument()
    expect(heads()).toHaveLength(2)
    broken = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByText(/could not be read/)).toBeNull())
    expect(within(screen.getByRole('combobox', { name: 'Run' })).getByRole('option', { name: 'Launch' })).toBeInTheDocument()
  })
})
