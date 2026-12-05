import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { ProjectScreen } from '../screens/ProjectScreen'
import { routeFetch, type Harness } from '../test/liveHarness'
import { PID, projectPageRoutes } from '../test/fixtures/project/wire'

// The served app, fetch stubbed by exact URL: the project page reads its own project, never a sample.
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())
// jsdom has no WebGL: the step-flow scene is stood in (its own surface is proved in step-graph-surface.test.tsx)
vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

let net: Harness
beforeEach(() => {
  net = routeFetch(projectPageRoutes())
})
afterEach(() => net.restore())

async function renderProject(): Promise<void> {
  render(
    <MemoryRouter initialEntries={[`/project/${PID}`]}>
      <Routes>
        <Route path="/project/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { name: 'Launch notes site' })
}

describe('ProjectScreen chat', () => {
  it('appends the owner message when the composer is submitted, then clears it', async () => {
    await renderProject()
    const input = (await screen.findByRole('textbox', { name: /message identity/i })) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'What is the status?' } })
    fireEvent.submit(input.closest('form') as HTMLFormElement)
    expect(await screen.findByText('What is the status?')).toBeInTheDocument()
    expect(input.value).toBe('')
    expect(net.unmatched()).toEqual([])
  })

  it('closes and reopens the chat column', async () => {
    await renderProject()
    expect(await screen.findByLabelText(/chat with identity/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close chat' }))
    expect(screen.queryByLabelText(/chat with identity/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /chat with identity/i }))
    expect(screen.getByLabelText(/chat with identity/i)).toBeInTheDocument()
    expect(net.unmatched()).toEqual([])
  })
})
