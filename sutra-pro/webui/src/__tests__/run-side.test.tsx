/** The right column of a run: one thing at a time. A workflow, somebody of the team, everything that happened, what the team decided, the earlier
 *  versions and runs; what each reads, says and leads to, and what it says when the record does not hold something. */
import type { ReactElement } from 'react'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useRun } from '../screens/team/RunContext'
import { RunSide } from '../screens/team/side/RunSide'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { COUNTS, fnRow } from '../test/stripKit'
import { T0, TEAM, call, file, flow, live, mountRun, runAt, said } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'

vi.mock('../components/session/AgentSession', () => ({
  AgentSession: (p: { deptId?: string; agent?: string; runId?: string; mode?: string }) => <div data-testid="session">{[p.deptId, p.agent, p.runId ?? 'now', p.mode].join(' ')}</div>,
}))

const RUN = runAt(T0)
const SAVED = 'j2-20261101-100000-aaaa'
const FLOW = {
  id: 'W-3', purpose: 'Read the mail', method: 'By hand',
  checks: [{ text: 'It reads', met: true, note: '' }, { text: 'It is quick', met: null, note: '' }],
  how: { model: 'claude-opus-5-6', effort: 'high', skills: ['mail'], reason: '', library: { template: 'reader', version: 2, action: 'reused', reason: 'It fits' } },
  asked: [{ id: 'e1', asked_by: 'W-3', to: 'identity', question: 'Which mailbox?', answer: 'The first' }, { id: 'e2', asked_by: 'W-1', to: 'W-3', question: 'Is it ready?', answer: '', status: 'refused' }],
  lines: { 'app/read.py': 120 },
}
/** W1 is built, W3 is at work by Builder 2 and reads W1, W4 waits for W3. */
const GIVEN: Given = {
  flows: [
    flow('W-1', { name: 'Find the rules', files: [file('specs/rules.md')] }),
    flow('W-3', { name: 'Read the mail', status: 'running', atoms: '', reads: ['W-1'], given: ['specs/rules.md'], files: [file('app/read.py')], checks: { passed: 1, run: 1 } }),
    flow('W-4', { name: 'Send it', status: 'registered', atoms: '', reads: ['W-3'], checks: { passed: 0, run: 0 } }),
  ],
  state: { live: live({ 'W-3': T0 + 600 }, 'Writing app/read.py'), call_log: [call(1, 'adaptation', '09:02:00', 60, 0.2), call(2, 'W-1', '09:12:00', 540, 0.5)] },
  chat: [said(1, 'user', 'Build a page', '09:00:01'), said(2, 'identity', '@Requester I have what I need.', '09:01:00')],
}
/** What Raw chat has of one agent's calls. */
const callsOf = (who: string, run: string): string => `GET /api/calls?dept=${TEAM}&run=${run}&fn=${who}&limit=1&order=new`
const KEPT: RouteTable = Object.fromEntries([['audit', RUN], ['W-3', RUN], ['audit', SAVED]].map(([who, run]) => [callsOf(who!, run!), { total: 4, fns: [{ fn: who, calls: 4, unkept: 1 }] }]))
/** The chat has nothing in it yet. */
const CHAT: RouteTable = { [`GET /api/chats?node_id=${TEAM}&include=archived&own=true`]: [], [`GET /api/teams/${TEAM}/agents`]: [], 'GET /api/chats/cs_27a6fc733411': () => errorEnvelope(404, 'x', 'x'), 'GET /api/chats/cs_27a6fc733411/messages?after=0&limit=200': { messages: [], next_after: 0 } }
const QUIET: RouteTable = { [`GET /api/decisions?dept=${TEAM}`]: { decisions: [] } }

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  // whatever the record leaves out, nothing of the machine shows
  expect(shownBad).toEqual([])
  shownBad = []
})
let shownBad: string[] = []
function Opener(): ReactElement {
  const { go } = useRun()
  return <button onClick={() => go({ side: 'workflow', of: 'W-1' })}>opener</button>
}
function open(given: Given, routes: RouteTable = {}): Mounted {
  h = routeFetch({ ...KEPT, ...routes })
  return mountRun(<><Opener /><RunSide /></>, { ...GIVEN, ...given })
}
const panel = async (name: string): Promise<HTMLElement> => screen.findByRole('complementary', { name })
const clean = (el: HTMLElement): void => {
  if (/undefined|null|NaN|@Requester|mcp__/.test(el.textContent ?? '')) shownBad.push(el.textContent ?? '')
  for (const h3 of Array.from(el.querySelectorAll('.rs-part h3'))) if (h3.closest('.rs-part')!.textContent === h3.textContent) shownBad.push(`empty: ${h3.textContent}`)
}
const part = (el: HTMLElement, title: string): HTMLElement => within(el).getByRole('heading', { name: title }).closest('section')!
const items = (el: HTMLElement): string[] => within(el).getAllByRole('listitem').map((x) => x.textContent!)

describe('the column', () => {
  const F1 = { [`GET /api/workflow?dept=${TEAM}&id=W-1`]: { id: 'W-1', checks: [] } }

  it('takes the focus when something opens; Escape and the cross close it, and the focus goes back to what opened it', async () => {
    const page = open({ view: { side: '' } }, { ...F1, [`GET /api/chats?node_id=${TEAM}&include=archived&own=true`]: [] })
    const opener = screen.getByRole('button', { name: 'opener' })
    for (const shut of [(p: HTMLElement) => fireEvent.keyDown(p, { key: 'Escape' }), (p: HTMLElement) => fireEvent.click(within(p).getByRole('button', { name: 'Close' }))]) {
      opener.focus()
      fireEvent.click(opener)
      const p = await panel('W1 Find the rules')
      expect(p.parentElement).toHaveFocus()
      shut(p)
      expect(page.view()).toMatchObject({ side: '', of: '' }) // the chat was folded before: it is folded again
      expect(opener).toHaveFocus()
    }
  })

  it('the button that folds the chat gives the focus to the one that opens it, and back again', async () => {
    open({ view: { side: 'chat' } }, CHAT)
    expect(screen.getByRole('button', { name: 'Fold the chat' })).not.toHaveFocus() // a chat that just stands there takes nothing
    fireEvent.click(screen.getByRole('button', { name: 'Fold the chat' }))
    expect(await screen.findByRole('button', { name: 'Open the chat' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Open the chat' }))
    expect(await screen.findByRole('button', { name: 'Fold the chat' })).toHaveFocus()
  })

  it('from one detail to the next the keyboard stays in the column; a press on the Map keeps the focus there', async () => {
    const routes = { ...F1, ...CHAT, [`GET /api/workflow?dept=${TEAM}&id=W-3`]: FLOW, [`GET /api/workflow?dept=${TEAM}&id=W-4`]: { id: 'W-4', checks: [] } }
    h = routeFetch(routes)
    const page = mountRun(
      <>
        <div className="rm">
          <Opener />
        </div>
        <RunSide />
      </>,
      { ...GIVEN, view: { side: 'workflow', of: 'W-3' } },
    )
    const next = within(await panel('W3 Read the mail')).getByRole('button', { name: /^W4/ })
    next.focus()
    fireEvent.pointerDown(next)
    fireEvent.click(next)
    const p = await panel('W4 Send it')
    expect(p.parentElement).toHaveFocus()
    fireEvent.keyDown(p.parentElement!, { key: 'Escape' })
    expect(page.view().side).toBe('chat')
    const onMap = screen.getByRole('button', { name: 'opener' })
    fireEvent.pointerDown(onMap)
    onMap.focus()
    fireEvent.click(onMap)
    await panel('W1 Find the rules')
    expect(onMap).toHaveFocus()
  })

  it('says so when the run has no such workflow, while the plan is read, and when it could not be', async () => {
    const page = open({ view: { side: 'workflow', of: 'W-77' } })
    expect(await screen.findByText('This run has no such workflow.')).toBeInTheDocument()
    page.now({ flows: null })
    expect(screen.getByRole('status', { name: 'Loading the workflow' })).toBeInTheDocument()
    page.now({ mapError: 'It did not answer.' })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(page.reload).toHaveBeenCalled()
  })
})

describe('a workflow', () => {
  const URL = `GET /api/workflow?dept=${TEAM}&id=W-3`

  it('says how it stands, what it has to meet, its files, how it is made, and what it asked', async () => {
    const page = open({ view: { side: 'workflow', of: 'W-3' } }, { [URL]: FLOW, [`GET /api/activity?dept=${TEAM}&run=${RUN}&who=W-3`]: {}, [`GET /api/teams/${TEAM}/agents`]: [] })
    const p = await panel('W3 Read the mail')
    await within(p).findByText('It reads')
    expect(p).toHaveTextContent('Builder 2 has been at it for')
    expect(part(p, 'It is done when')).toHaveTextContent('1 of 2')
    expect(within(part(p, 'It is done when')).getAllByRole('img').map((x) => x.getAttribute('aria-label'))).toEqual(['passed', 'not run yet'])
    expect(items(part(p, 'Its files'))).toEqual(['read.py120 lines', 'rules.mdW1 Find the rules', 'W4 Send it'])
    expect(part(p, 'How it is made')).toHaveTextContent('Runs onOpus 5.6, high effort')
    expect(within(p).getByRole('link', { name: 'reader' })).toHaveAttribute('href', expect.stringContaining('reader'))
    expect(part(p, 'How it is made')).toHaveTextContent('used as it was')
    fireEvent.click(within(p).getByRole('button', { name: /^What it asked, and told/ }))
    expect(p).toHaveTextContent('It asked the Chief of Staff')
    expect(p).toHaveTextContent('Is it ready?It was turned down.')
    clean(p)
    fireEvent.click(within(p).getByRole('button', { name: /^read.py/ }))
    fireEvent.click(within(p).getByRole('button', { name: 'See it on the map' }))
    fireEvent.click(within(p).getByRole('button', { name: 'Builder 2' }))
    expect(page.went).toEqual([{ tab: 'files', file: 'app/read.py' }, { tab: 'map', at: 'W-3', through: true }, { side: 'agent', of: 'W-3' }])
  })

  it('a question about it is begun in the chat, and nothing is sent', async () => {
    open({ view: { side: 'workflow', of: 'W-3' } }, { ...CHAT, [URL]: FLOW })
    fireEvent.click(within(await panel('W3 Read the mail')).getByRole('button', { name: 'Ask about it' }))
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('About W3 Read the mail: '))
    expect(h!.calls().filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('says first what it does, in the words of what you asked for; why the plan has it stands under its own head', async () => {
    const flows = GIVEN.flows!.map((f) => (f.id === 'W-3' ? { ...f, purpose: 'Nothing reads the mail', covers: ['Every new mail is read once', 'Old mail is left alone', 'It stops at midnight'], method: 'Write read.py. Test it.' } : f))
    const page = open({ flows, view: { side: 'workflow', of: 'W-3' } }, { [URL]: { ...FLOW, purpose: 'Nothing reads the mail', method: 'Write read.py. Test it.' } })
    const p = await panel('W3 Read the mail')
    await within(p).findByText('It reads')
    expect(p).toHaveTextContent('Every new mail is read once. It takes care of 2 more things you asked for.')
    expect(p.textContent!.indexOf('Every new mail')).toBeLessThan(p.textContent!.indexOf('Builder 2 has been'))
    expect(part(p, 'Why it was needed')).toHaveTextContent('Nothing reads the mail')
    page.now({ flows: flows.map((f) => ({ ...f, covers: [] })) })
    expect(p).toHaveTextContent('Write read.py.')
    expect(part(p, 'Why it was needed')).toHaveTextContent('Nothing reads the mail')
  })

  it('says which files it will make, and the sign of a file is full only when it is finished', async () => {
    const flows = GIVEN.flows!.map((f) => (f.id === 'W-3' ? { ...f, plans: ['app/read.py', 'app/test_read.py'] } : f))
    open({ flows, view: { side: 'workflow', of: 'W-3' } }, { [URL]: FLOW })
    const files = part(await panel('W3 Read the mail'), 'Its files')
    expect(files).toHaveTextContent('Will maketest_read.pyMade from')
    expect(Array.from(files.querySelectorAll('.rs-dia')).map((x) => x.classList.contains('made'))).toEqual([false, false, true])
  })

  it('a template that was made for it says what it asks of each file; a skill leads to the library and says how it stood', async () => {
    const how = { model: 'opus', skills: ['paged-services v1 (provisional)', 'mail'], template: 'W-3 template v1', workflow_template: { label: 'W-3 template v1', files: [{ path: 'app/read.py', format: 'text', checks: ['It has a title', 'It has a date', 'It has a sender', 'It is short'] }] } }
    open({ view: { side: 'workflow', of: 'W-3' } }, { [URL]: { ...FLOW, how } })
    const p = await panel('W3 Read the mail')
    await within(p).findByText('It reads')
    const made = part(p, 'How it is made')
    expect(made).toHaveTextContent('TemplateMade for this workflowread.py: It has a title; It has a date; 2 more')
    expect(made).toHaveTextContent('SkillsPaged services (on trial), mail')
    expect(within(made).getByRole('link', { name: 'Paged services' })).toHaveAttribute('href', '#/library?entry=paged-services&tab=skills')
    expect(made).not.toHaveTextContent(/template v1|provisional/)
  })

  it('one that nobody began because something it needs is not built says that, without red and without a failed check', async () => {
    const flows = [flow('W-9', { name: 'Rules', status: 'failed', atoms: 'verify_failed', checks: { passed: 0, run: 1 } }), flow('W-4', { name: 'Send it', status: 'failed', atoms: 'abandoned', unbuilt: true, reads: ['W-9'], checks: { passed: 0, run: 0 } })]
    open({ flows, state: { live: {}, status: 'waiting', outcome: 'Stopped' }, view: { side: 'workflow', of: 'W-4' } }, { [`GET /api/workflow?dept=${TEAM}&id=W-4`]: { id: 'W-4', checks: [{ text: 'It sends', met: null }] } })
    const p = await panel('W4 Send it')
    await within(p).findByText('It sends')
    expect(p).toHaveTextContent('Not built. It needs W9, which is not built.')
    expect(p).not.toHaveTextContent(/did not pass|failed/)
    expect(p.querySelector('.k-bad')).toBeNull()
  })

  it('one that is built and waits for its run with your real data says that, and its files are made', async () => {
    const flows = [flow('W-3', { name: 'Read the mail', awaitsRealRun: true, plans: ['app/read.py', 'app/more.py'], files: [file('app/read.py')] }), flow('W-4', { name: 'Send it', status: 'registered', reads: ['W-3'], checks: { passed: 0, run: 0 } })]
    open({ flows, state: { live: {}, status: 'waiting', outcome: 'Stopped' }, view: { side: 'workflow', of: 'W-3' } }, { [URL]: FLOW })
    const p = await panel('W3 Read the mail')
    await within(p).findByText('It reads')
    expect(p).toHaveTextContent('Built, waits for its run with your real data.')
    expect(part(p, 'Its files')).not.toHaveTextContent('Will make')
  })

  it('one that is being made again says how many faults are fixed now, and which', async () => {
    const flows = GIVEN.flows!.map((f) => (f.id === 'W-3' ? { ...f, checks: { passed: 1, run: 2 } } : f))
    open({ flows, view: { side: 'workflow', of: 'W-3' } }, { [URL]: { ...FLOW, checks: [FLOW.checks[0], { text: 'It retries', met: false, note: 'It gave up' }] } })
    const p = await panel('W3 Read the mail')
    await within(p).findByText('It retries')
    expect(p).toHaveTextContent('Builder 2 is fixing 1 fault now.')
    expect(part(p, 'What went wrong')).toHaveTextContent('It gave up')
  })

  it('a failed one says first what went wrong', async () => {
    const bad = flow('W-3', { name: 'Read the mail', status: 'failed', atoms: 'verify_failed', checks: { passed: 1, run: 2 } })
    open({ flows: [bad], state: { live: {} }, view: { side: 'workflow', of: 'W-3' } }, { [URL]: { ...FLOW, checks: [FLOW.checks[0], { text: 'It retries', met: false, note: 'It gave up' }] } })
    const p = await panel('W3 Read the mail')
    await within(p).findByText('It retries')
    expect(part(p, 'What went wrong')).toHaveTextContent('1 of 2')
    expect(part(p, 'What went wrong')).toHaveTextContent('It gave up')
    expect(within(part(p, 'It is done when')).queryByText('It retries')).toBeNull()
    expect(within(p).getAllByRole('heading')[0]).toHaveTextContent('What went wrong')
  })

  it('the sentence agrees with the checks that the record names, and a plan without a template says nothing of one', async () => {
    const old = flow('W-3', { name: 'Read the mail', status: 'failed', atoms: 'verify_failed', checks: { passed: 1, run: 2 } })
    open({ flows: [old], state: { live: {}, call_log: [] }, view: { side: 'workflow', of: 'W-3' } }, { [URL]: { id: 'W-3', checks: [{ text: 'It reads', met: true }, { text: 'It is quick', met: true }], how: { model: 'haiku', template: 'none' } } })
    const p = await panel('W3 Read the mail')
    await within(p).findByText('It is quick')
    expect(p).toHaveTextContent('It failed, although the checks that ran had passed.')
    expect(part(p, 'How it is made')).toHaveTextContent('Runs onHaiku')
    expect(within(p).queryByText('Template')).toBeNull()
  })

  it('a run from before the record kept it: only what is known, no empty heading', async () => {
    const old = flow('W-3', { name: 'Read the mail', checks: { passed: 4, run: 4 } })
    open({ flows: [old], state: { live: {}, call_log: [] }, view: { side: 'workflow', of: 'W-3' } }, { [URL]: () => errorEnvelope(404, 'not_found', 'none') })
    const p = await panel('W3 Read the mail')
    expect(await within(p).findByText('4 checks passed. The record does not name them.')).toBeInTheDocument()
    expect(within(p).getAllByRole('heading').map((x) => x.textContent)).toEqual(['It is done when'])
    clean(p)
  })

  it('checks that cannot be read say so, and are read again', async () => {
    let n = 0
    open({ view: { side: 'workflow', of: 'W-3' } }, { [URL]: () => (n++ === 0 ? errorEnvelope(500, 'boom', 'boom') : FLOW) })
    const p = await panel('W3 Read the mail')
    expect(await within(p).findByRole('alert')).toHaveTextContent('Its checks could not be read.')
    fireEvent.click(within(p).getByRole('button', { name: 'Try again' }))
    expect(await within(p).findByText('It reads')).toBeInTheDocument()
  })
})

describe('somebody of the team', () => {
  const reads = (who: string, events: object[], run = RUN): RouteTable => ({
    [`GET /api/activity?dept=${TEAM}&run=${run}&who=${who}`]: { who, events },
    [`GET /api/teams/${TEAM}/agents`]: [fnRow('audit', { usage: { calls: 4, usd: 0.5, tokens_in: 100_000, tokens_out: 5, by_purpose: {} } }), fnRow('W-3', { kind: 'step', effective: { model: 'sonnet' }, usage: { calls: 1200, usd: 1.5, tokens_in: 0, tokens_out: 0, by_purpose: {} } })],
    [`GET /api/agent-counters?dept=${TEAM}`]: COUNTS,
  })

  it('a function: what it is for, what it did with whom, and this run’s numbers', async () => {
    open({ view: { side: 'agent', of: 'audit' } }, reads('audit', [
      { kind: 'msg', t: '09:20:00', id: 1, msg: { who: 'coordination', text: '@Audit Please look' } },
      { kind: 'msg', t: '09:21:00', id: 2, msg: { who: 'audit', text: '@Requester It is good.' } },
      { kind: 'msg', t: '09:22:00', id: 3, msg: { who: 'audit', text: '@W-3 Builder Again, please' } },
    ]))
    const p = await panel('Reviewer')
    await within(p).findByText('It is good.')
    expect(p).toHaveTextContent('Checks what was built against what you asked for')
    expect(items(part(p, 'What it did'))).toEqual(['09:22Again, pleaseTo W3 Read the mail', '09:21It is good.To you', '09:20Please lookFrom the Orchestrator'])
    await waitFor(() => expect(part(p, 'This run')).toHaveTextContent('Sent back2'))
    expect(part(p, 'This run')).toHaveTextContent('Runs onSonnet, high effortCalls4Words readabout 75,000Cost$0.50')
    clean(p)
  })

  it('a builder at work: what it does now, and its workflow; the counts of the functions are not asked for', async () => {
    const page = open({ view: { side: 'agent', of: 'W-3' } }, { ...reads('W-3', []), [`GET /api/workflow?dept=${TEAM}&id=W-3`]: FLOW })
    const p = await panel('Builder 2')
    expect(p).toHaveTextContent('At work on W3 Read the mail')
    expect(items(part(p, 'What it did'))[0]).toContain('Writing app/read.py')
    await waitFor(() => expect(part(p, 'This run')).toHaveTextContent('Calls1,200'))
    expect(h!.calls().some((c) => c.url.startsWith('/api/agent-counters'))).toBe(false)
    fireEvent.click(within(p).getByRole('button', { name: 'W3 Read the mail' }))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-3' }])
  })

  it('without one kept call there is no session, so no terminal to open', async () => {
    open({ view: { side: 'agent', of: 'audit' } }, { ...reads('audit', []), [callsOf('audit', RUN)]: { total: 4, unkept: 4, fns: [{ fn: 'audit', calls: 4, unkept: 4 }] } })
    const p = await panel('Reviewer')
    await waitFor(() => expect(within(p).queryByRole('button', { name: 'Open in a terminal' })).toBeNull())
    expect(within(p).getByRole('link', { name: 'Every word of it' })).toBeInTheDocument()
  })

  it('its terminal opens in the same column (D891), of the run that is shown, and leads back', async () => {
    open({ run: SAVED, state: { live: {} }, view: { side: 'agent', of: 'audit' } }, {
      [`GET /api/activity?dept=${TEAM}&run=${SAVED}&who=audit`]: {},
      [`GET /api/teams/${TEAM}/agents?run=${SAVED}`]: [],
      [`GET /api/agent-counters?dept=${TEAM}&run=${SAVED}`]: {},
    })
    const p = await panel('Reviewer')
    expect(await within(p).findByText('Nothing yet in this run.')).toBeInTheDocument()
    expect(await within(p).findByText('It made no call yet.')).toBeInTheDocument()
    clean(p)
    expect(within(p).getByRole('link', { name: 'Every word of it' })).toHaveAttribute('href', expect.stringContaining(SAVED))
    fireEvent.click(within(p).getByRole('button', { name: 'Open in a terminal' }))
    expect(within(await panel('Reviewer, terminal')).getByTestId('session')).toHaveTextContent(`${TEAM} audit ${SAVED} terminal`)
    const back = screen.getByRole('button', { name: 'Back to Reviewer' })
    expect(back).toHaveFocus()
    fireEvent.keyDown(back, { key: 'Escape' }) // one step back, not out of the column
    await panel('Reviewer')
    expect(screen.getByRole('button', { name: 'Open in a terminal' })).toHaveFocus()
  })

  it('what cannot be read says so, each part by itself', async () => {
    const no = () => errorEnvelope(500, 'boom', 'boom')
    open({ view: { side: 'agent', of: 'audit' } }, { [`GET /api/activity?dept=${TEAM}&run=${RUN}&who=audit`]: no, [`GET /api/teams/${TEAM}/agents`]: no, [`GET /api/agent-counters?dept=${TEAM}`]: no })
    const p = await panel('Reviewer')
    await waitFor(() => expect(within(p).getAllByRole('alert').map((x) => x.textContent)).toEqual(['What it did could not be read.Try again', 'Its numbers could not be read.Try again']))
  })
})

describe('all activity, and what the team decided', () => {
  it('who is at work first, then what happened, newest first; each workflow opens', async () => {
    const page = open({ view: { side: 'activity' } }, { ...QUIET, [`GET /api/workflow?dept=${TEAM}&id=W-1`]: FLOW })
    const p = await panel('All activity')
    const rows = items(p)
    expect(rows[0]).toContain('W3 Read the mail: writing app/read.pyBuilder 2')
    expect(p).toHaveTextContent('I have what I need.')
    expect(rows.findIndex((r) => r.includes('finished W1'))).toBeLessThan(rows.findIndex((r) => r.includes('You sent the request.')))
    clean(p)
    fireEvent.click(within(p).getByRole('button', { name: 'W1 Find the rules' }))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-1' }])
  })

  it('what the agents told each other comes only when you ask for it', async () => {
    open({ chat: [...(GIVEN.chat ?? []), said(90, 'coordination', '@Priority W-1 is ready.', '09:30:00', false)], view: { side: 'activity' } }, QUIET)
    const p = await panel('All activity')
    expect(p).not.toHaveTextContent('wrote to the Budget Manager')
    fireEvent.click(within(p).getByRole('button', { name: /^Show all \d+$/ }))
    expect(p).toHaveTextContent('The Orchestrator wrote to the Budget Manager')
    fireEvent.click(within(p).getByRole('button', { name: 'Leave it out' }))
    expect(p).not.toHaveTextContent('wrote to the Budget Manager')
  })

  it('a stopped run has nobody at work, whatever its record still names', async () => {
    open({ state: { ...GIVEN.state, status: 'waiting', outcome: 'Stopped' }, view: { side: 'activity' } }, QUIET)
    expect(await panel('All activity')).not.toHaveTextContent('writing app/read.py')
  })

  const DECIDED = { decisions: [{ id: 'a', kind: 'answer', t: '', text: 'Blue', about: 'Which colour?', workflow: 'W-1' }, { id: 'b', kind: 'fact', t: '', text: 'English', about: 'The language', workflow: '' }] }
  const MEMORY = `/api/teams/${TEAM}/memory`

  it('a decision: what it was about, Keep it writes it into what the team remembers, Change it begins a sentence in the chat', async () => {
    const page = open({ view: { side: 'decisions' } }, { [`GET /api/decisions?dept=${TEAM}`]: DECIDED, [`GET ${MEMORY}`]: { entries: [] }, [`POST ${MEMORY}`]: { n: 1, text: '', source: 'you', at: '', ref: '', on: true }, [`GET /api/chats?node_id=${TEAM}&include=archived&own=true`]: [], [`GET /api/teams/${TEAM}/agents`]: [], 'GET /api/chats/cs_27a6fc733411': () => errorEnvelope(404, 'x', 'x'), 'GET /api/chats/cs_27a6fc733411/messages?after=0&limit=200': { messages: [], next_after: 0 } })
    const p = await panel('All activity')
    const [first, second] = await within(p).findAllByRole('listitem')
    expect(first).toHaveTextContent('English.Nobody had said: The language.')
    expect(second).toHaveTextContent('Blue.The question was: Which colour?')
    fireEvent.click(within(second!).getByRole('button', { name: 'Keep it' }))
    expect(await within(second!).findByText('You kept it')).toBeInTheDocument()
    expect(h!.calls().filter((c) => c.method === 'POST').map((c) => [c.url, JSON.stringify(c.body)])).toEqual([[MEMORY, expect.stringContaining('Which colour? Blue.')]])
    fireEvent.click(within(first!).getByRole('button', { name: 'Change it' }))
    expect(page.view().side).toBe('chat')
  })

  it('none, and not readable', async () => {
    open({ view: { side: 'decisions' } }, { ...QUIET, [`GET ${MEMORY}`]: { entries: [] } })
    expect(await screen.findByText(/^The team decided nothing by itself in this run/)).toBeInTheDocument()
    cleanup()
    h!.restore()
    open({ view: { side: 'decisions' } }, { [`GET /api/decisions?dept=${TEAM}`]: () => errorEnvelope(500, 'boom', 'boom') })
    expect(await screen.findByRole('alert')).toHaveTextContent('The decisions could not be read.')
  })
})

describe('earlier versions and runs', () => {
  const LIST = `GET /api/runlist?dept=${TEAM}`, REFS = `GET /api/departments/${TEAM}/runs`, CHANGES = `GET /api/changes?dept=${TEAM}`

  it('the versions of this run, and the runs before it with how each ended', async () => {
    const page = open({ flows: [...GIVEN.flows!, flow('W-5', { name: 'Make it blue', cycle: 2 })], view: { side: 'earlier' } }, {
      [`GET /api/workflow?dept=${TEAM}&id=W-5`]: FLOW,
      [CHANGES]: { changes: [{ cycle: 2, request: 'Paint it blue' }] },
      [LIST]: { runs: [{ id: RUN, title: 'This one' }, { id: SAVED, title: 'The first try' }] },
      [REFS]: [{ run_id: SAVED, status: 'crashed', started_at: '2026-11-01T10:00:00Z', worked_s: 1500, usd: 0.8 }],
    })
    const p = await panel('Earlier versions and runs')
    const link = await within(p).findByRole('link', { name: /The first try/ })
    expect(link).toHaveTextContent('$0.80, 25 min, it broke off')
    expect(link).toHaveAttribute('href', `/team/${TEAM}?run=${SAVED}`)
    expect(within(p).queryByText('This one')).toBeNull()
    expect(p).toHaveTextContent('Paint it blue.')
    fireEvent.click(within(p).getAllByRole('button', { name: 'Look' })[0]!)
    fireEvent.click(within(p).getByRole('button', { name: /Make it blue/ }))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-5' }])
    clean(p)
  })

  it('the first run has none; a list that cannot be read says so', async () => {
    open({ view: { side: 'earlier' } }, { [CHANGES]: {}, [LIST]: { runs: [] }, [REFS]: [] })
    expect(await screen.findByText('None. This is the first one.')).toBeInTheDocument()
    cleanup()
    h!.restore()
    open({ view: { side: 'earlier' } }, { [CHANGES]: {}, [LIST]: () => errorEnvelope(500, 'boom', 'boom'), [REFS]: [] })
    expect(await screen.findByRole('alert')).toHaveTextContent('The earlier runs could not be read.')
  })
})
