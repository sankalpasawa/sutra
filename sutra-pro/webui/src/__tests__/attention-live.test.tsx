import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { answerQuestion, cardOptions, decide, mapHeadsUp, mapNeedsYou, optionText, questionBody, retryTask } from '../api/attention'
import { errorEnvelope } from '../test/liveHarness'
import { change, closeAttention, finished, openAttention, posts, question, stopped } from '../test/openAttention'

/** What Attention reads and what each press sends. */

const PROJECT = 'prj_9f8e7d6c5b4a'
const permission = (over: Record<string, unknown> = {}, about: Record<string, unknown> = {}) =>
  question({
    message_id: 70,
    session_id: 'cs_org',
    kind: 'node_approval',
    dept_id: null,
    dept_name: '',
    text: 'Send needs your GitHub account.',
    options: ['allow_once', 'allow_project', 'deny'],
    approval: { project_id: PROJECT, title: 'Close the books', approval_id: 'apr_1', about: 'connector', item: '', ...about },
    ...over,
  })

describe('the rows of the wire', () => {
  it('a question keeps its options, its chat and how long it waits', () => {
    expect(mapNeedsYou(question() as never)).toMatchObject({ messageId: 42, sessionId: 'cs_dept_inbox', kind: 'question', deptId: 'inbox', deptName: 'Inbox digest', options: ['Keep working', 'Take it as it is'], waitingS: 240, changeId: null })
  })
  it('a change keeps its id, a team without a name is called by its id, an unknown kind reads as a question', () => {
    expect(mapNeedsYou(change() as never).changeId).toBe('chg-1042')
    expect(mapNeedsYou({ message_id: 1, session_id: 's', kind: 'weird', dept_id: 'd', asked_at: '' })).toMatchObject({ kind: 'question', deptName: 'd' })
  })
  it('a permission of a project carries where it is answered', () => {
    expect(mapNeedsYou(permission() as never).approval).toEqual({ projectId: PROJECT, title: 'Close the books', approvalId: 'apr_1', about: 'connector', item: '', step: '', until: '', late: false })
  })
  it('a finished step keeps its project, an ordinary run has none, and a stopped one keeps what it had asked', () => {
    expect(mapHeadsUp(finished(1, { project_id: PROJECT }) as never).projectId).toBe(PROJECT)
    expect(mapHeadsUp(stopped() as never)).toMatchObject({ projectId: null, asked: '' })
    expect(mapHeadsUp(stopped({ asked: 'Which colours?' }) as never).asked).toBe('Which colours?')
  })
  it('the options are taken off the end of the question, and are counted from 1', () => {
    expect(questionBody('Keep working?\nOption 1: Yes\nOption 2: No')).toBe('Keep working?')
    expect(questionBody('What headline?')).toBe('What headline?')
    expect(optionText(1)).toBe('Option 2')
  })
  it('an approval without options still has a yes and a no; a question without options has none', () => {
    expect(cardOptions({ kind: 'approval', options: [] }).map((o) => o.send)).toEqual(['Yes', 'No'])
    expect(cardOptions({ kind: 'question', options: [] })).toEqual([])
  })
})

describe('the writes', () => {
  const sent = async (act: () => Promise<unknown>): Promise<[string, unknown]> => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', f)
    try {
      await act()
      const [url, init] = f.mock.calls[0] as [string, RequestInit]
      expect(init.method).toBe('POST')
      return [url, init.body ? JSON.parse(String(init.body)) : undefined]
    } finally {
      vi.unstubAllGlobals()
    }
  }
  const at = { sessionId: 'cs_org', messageId: 70 }
  const of = (about: string, item = '') => ({ ...at, approval: { projectId: PROJECT, title: '', approvalId: 'apr_1', about, item, step: '', until: '', late: false } })

  it('a question is answered in its own chat, and the answer names it', async () => {
    expect(await sent(() => answerQuestion({ sessionId: 'cs_dept_inbox', messageId: 42 }, 'Option 2'))).toEqual(['/api/chats/cs_dept_inbox/messages', { text: 'Option 2', answers: 42 }])
  })
  it('a change of the Agent Org is a choice in the chat of the company', async () => {
    expect(await sent(() => decide(at, 'Approve'))).toEqual(['/api/chats/cs_org/messages', { text: 'Approve', choice: { message_id: 70, option: 'Approve' } }])
  })
  it("a project's permission is answered on the project's own route", async () => {
    expect(await sent(() => decide(of('connector'), 'allow_project'))).toEqual([`/api/projects/${PROJECT}/approvals/apr_1`, { decision: 'allow_project' }])
  })
  it('a permission of the computer is looked at again, or skipped', async () => {
    expect((await sent(() => decide(of('system', 'screen'), 'check_again')))[0]).toBe(`/api/projects/${PROJECT}/system/screen/check`)
    expect((await sent(() => decide(of('system', 'screen'), 'skip')))[0]).toBe(`/api/projects/${PROJECT}/system/screen/skip`)
  })
  it('a run is started once more by its own route', async () => {
    expect((await sent(() => retryTask('tsk_0a1b2c3d4e5f')))[0]).toBe('/api/tasks/tsk_0a1b2c3d4e5f/retry')
  })
})

describe('answering on the page', () => {
  afterEach(closeAttention)
  const press = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('button', { name }))

  it('nothing is sent by choosing; "Answer" sends the option, the next question opens and a line says what goes on', async () => {
    let needs = [question(), change()]
    const h = await openAttention(() => needs, [], { 'POST /api/chats/cs_dept_inbox/messages': {} })
    fireEvent.click(await screen.findByRole('radio', { name: /Take it as it is/ }))
    expect(posts(h)).toEqual([])
    needs = [change()]
    press('Answer')
    expect(await screen.findByRole('heading', { name: 'Add a new team, Pulse, to your org?' })).toBeInTheDocument()
    expect(posts(h)).toEqual([{ method: 'POST', url: '/api/chats/cs_dept_inbox/messages', body: { text: 'Option 2', answers: 42 } }])
    expect(screen.getByRole('heading', { level: 1, name: '1 thing needs you.' })).toBeInTheDocument()
    expect(screen.getByText('Your answer is with the team. Inbox digest goes on.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'The open one' })).toHaveFocus()
  })

  it('the line of what goes on leaves when the same project asks again, and when another one is opened', async () => {
    let needs = [question(), change(), question({ message_id: 44, dept_id: 'reports', dept_name: 'Reports', text: 'Which week?', options: ['This', 'Last'] })]
    const h = await openAttention(() => needs, [], { 'POST /api/chats/cs_dept_inbox/messages': () => ((needs = needs.filter((n) => n.dept_id !== 'inbox')), {}) }, '/attention?open=q42')
    const goesOn = (): HTMLElement | null => screen.queryByText('Your answer is with the team. Inbox digest goes on.')
    fireEvent.click(await screen.findByRole('radio', { name: /Take it as it is/ }))
    press('Answer')
    await waitFor(() => expect(goesOn()).toBeInTheDocument())
    needs = [...needs, question({ message_id: 45, text: 'And now?', options: ['Yes', 'No'] })]
    await act(async () => h.emit('needs_you.changed', {}))
    await waitFor(() => expect(goesOn()).toBeNull())
    needs = needs.filter((n) => n.message_id !== 45)
    await act(async () => h.emit('needs_you.changed', {}))
    await waitFor(() => expect(goesOn()).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /^needs you Which week/ }))
    expect(goesOn()).toBeNull()
  })

  it('the number keys choose and Enter answers', async () => {
    const h = await openAttention([question()], [], { 'POST /api/chats/cs_dept_inbox/messages': {} })
    await screen.findByRole('radio', { name: /Keep working/ })
    fireEvent.keyDown(document.body, { key: '1' })
    fireEvent.keyDown(document.body, { key: 'Enter' })
    await waitFor(() => expect(posts(h)[0]?.body).toEqual({ text: 'Option 1', answers: 42 }))
  })

  it('a question without options takes the words of the owner', async () => {
    const h = await openAttention([question({ text: 'What headline should the page use?', options: [] })], [], { 'POST /api/chats/cs_dept_inbox/messages': {} })
    fireEvent.change(await screen.findByRole('textbox', { name: /your answer/i }), { target: { value: 'A plain one' } })
    press('Answer')
    await waitFor(() => expect(posts(h)[0]?.body).toEqual({ text: 'A plain one', answers: 42 }))
  })

  it('a refused answer says why and stays open', async () => {
    await openAttention([question()], [], { 'POST /api/chats/cs_dept_inbox/messages': () => errorEnvelope(409, 'conflict', 'That question was answered already') })
    fireEvent.click(await screen.findByRole('radio', { name: /Keep working/ }))
    press('Answer')
    expect(await screen.findByText(/That question was answered already/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '1 thing needs you.' })).toBeInTheDocument()
  })

  it('"Later" opens the next one and sends nothing', async () => {
    const h = await openAttention([question(), change()], [])
    await screen.findByRole('heading', { name: 'Keep working, or take it as it is?' })
    press('Later')
    expect(screen.getByRole('heading', { name: 'Add a new team, Pulse, to your org?' })).toBeInTheDocument()
    expect(posts(h)).toEqual([])
  })

  it("a project's permission is offered in plain words and is really answered", async () => {
    const h = await openAttention([permission()], [], { [`POST /api/projects/${PROJECT}/approvals/apr_1`]: {} })
    const card = await screen.findByRole('article')
    const choices = within(card).getAllByRole('radio')
    expect(card).not.toHaveTextContent(/allow_once|allow_project/)
    fireEvent.click(choices[0])
    press('Answer')
    await waitFor(() => expect(posts(h)).toEqual([{ method: 'POST', url: `/api/projects/${PROJECT}/approvals/apr_1`, body: { decision: 'allow_once' } }]))
  })

  it('a permission of the computer shows what to press', async () => {
    await openAttention([permission({ text: 'The screen must be shared.', options: ['check_again', 'skip'] }, { about: 'system', item: 'screen' })], [], {
      [`GET /api/projects/${PROJECT}`]: { project: { id: PROJECT, title: 'x', status: 'running' }, nodes: [], edges: [], system_cards: [{ item: 'screen', label: 'Screen recording', steps: ['Open the settings', 'Switch it on'], affects: ['Look at the page'] }] },
    })
    expect(await screen.findByText('Switch it on')).toBeInTheDocument()
    expect(screen.getByText(/This holds up Look at the page/)).toBeInTheDocument()
  })

  it('a long question folds what stands under it', async () => {
    const long = Array.from({ length: 30 }, (_, i) => `Thread ${i + 1} looked urgent, so this is the long way of saying so.`).join(' ')
    await openAttention([question({ text: `${long} Should it go on?`, options: [] })], [])
    expect(await screen.findByRole('heading', { name: 'Should it go on?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument()
  })
})
