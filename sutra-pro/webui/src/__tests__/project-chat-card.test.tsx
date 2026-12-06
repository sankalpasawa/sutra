import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProjectScreen } from '../screens/ProjectScreen'
import type { ProjectSnapshot } from '../api/project'
import { routeFetch, type Harness } from '../test/liveHarness'
import { PID, projectPageRoutes, projectSnapshot } from '../test/fixtures/project/wire'

vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))
// the chat is replaced IN THIS TEST ONLY: it draws what the project page hands it (the cards and lines at the end of the thread, the control above the box)
vi.mock('../components/chat/LiveChat', () => ({
  LiveChat: (p: { who?: string; children?: ReactNode; controls?: ReactNode }) => (
    <aside aria-label={`Chat with ${p.who}`}>
      {p.children}
      <div data-testid="chat-controls">{p.controls}</div>
    </aside>
  ),
}))

const Q = { node_id: 'nd_000000000003', message_id: 7, session_id: 'cs_q0000000001', text: 'Which font should the site use?', options: ['Serif (recommended)', 'Sans'] }
const RELOAD = {
  [`GET /api/projects/${PID}/audit?after=2&limit=500`]: [],
  [`GET /api/projects/${PID}/messages?after=1&limit=500`]: [],
}

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})

async function mount(snapshot: ProjectSnapshot, routes: Record<string, unknown> = {}): Promise<HTMLElement> {
  h = routeFetch({ ...projectPageRoutes(snapshot), ...RELOAD, ...routes } as Parameters<typeof routeFetch>[0])
  render(
    <MemoryRouter initialEntries={[`/project/${PID}`]}>
      <Routes>
        <Route path="/project/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
  return screen.findByRole('complementary', { name: 'Chat with Identity' })
}
const posts = () => h!.calls().filter((c) => c.method === 'POST')
const asking = (over: Partial<typeof Q> = {}): ProjectSnapshot => ({ ...projectSnapshot(), questions: [{ ...Q, ...over }] })

describe('the project chat: a question as a decision card', () => {
  it('"Identity needs you", the question, the recommended option highlighted, and a button answers with its number', async () => {
    const chat = await mount(asking(), { [`POST /api/projects/${PID}/questions/7/answer`]: { delivered: 'x' } })
    const card = (await within(chat).findByText('Which font should the site use?')).closest('[data-ask-card]') as HTMLElement
    expect(within(card).getByText('Identity needs you')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Serif Recommended' })).toHaveClass('recommended')
    fireEvent.click(within(card).getByRole('button', { name: 'Sans' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: `/api/projects/${PID}/questions/7/answer`, body: { option: 2 } }]))
  })

  it('"Answer later · or type your own answer": the words go to the chat the question was asked in', async () => {
    const chat = await mount(asking({ options: [] }), { 'POST /api/chats/cs_q0000000001/messages': { id: 9 } })
    const box = await within(chat).findByLabelText('Your answer')
    expect(within(chat).getByRole('button', { name: 'Answer later' })).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'Something warm' } })
    fireEvent.click(within(chat).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: '/api/chats/cs_q0000000001/messages', body: { text: 'Something warm' } }]))
  })

  it('a question that names no chat has no box for words, only its buttons', async () => {
    const chat = await mount(asking({ session_id: '' }))
    await within(chat).findByRole('button', { name: 'Sans' })
    expect(within(chat).queryByLabelText('Your answer')).toBeNull()
  })

  it('"Answer later" folds the card and sends nothing', async () => {
    const chat = await mount(asking())
    fireEvent.click(await within(chat).findByRole('button', { name: 'Answer later' }))
    expect(within(chat).queryByRole('button', { name: 'Sans' })).toBeNull()
    expect(posts()).toEqual([])
  })

  it('a finished project asks nothing', async () => {
    const snap = { ...asking(), project: { ...projectSnapshot().project, status: 'done' as const } }
    const chat = await mount(snap)
    await screen.findByRole('heading', { name: 'Launch notes site' })
    expect(within(chat).queryByText('Which font should the site use?')).toBeNull()
  })
})

describe('the project chat: lines and the Pause control', () => {
  it('a progress line has the face of the step that did it and the time', async () => {
    const chat = await mount(projectSnapshot())
    const line = (await within(chat).findByText('Collect the notes handed its work to Build the site')).closest('.lc-log-line') as HTMLElement
    expect(line.querySelector('.avatar')).toHaveTextContent('C')
    expect(line.querySelector('time')?.textContent).toMatch(/^\d\d:\d\d$/)
  })

  it('Pause sits above the message box while the project runs and posts {resume:false}', async () => {
    await mount(projectSnapshot(), { [`POST /api/projects/${PID}/pause`]: { id: PID, status: 'running', paused: true } })
    fireEvent.click(await within(await screen.findByTestId('chat-controls')).findByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: `/api/projects/${PID}/pause`, body: { resume: false } }]))
  })

  it('a paused project offers Continue, which posts {resume:true}', async () => {
    await mount(projectSnapshot({ paused: true }), { [`POST /api/projects/${PID}/pause`]: { id: PID, status: 'running', paused: false } })
    fireEvent.click(await within(await screen.findByTestId('chat-controls')).findByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: `/api/projects/${PID}/pause`, body: { resume: true } }]))
  })

  it('no control once the project is over', async () => {
    await mount(projectSnapshot({ status: 'stopped' }))
    await screen.findByRole('heading', { name: 'Launch notes site' })
    expect(within(screen.getByTestId('chat-controls')).queryByRole('button')).toBeNull()
  })
})
