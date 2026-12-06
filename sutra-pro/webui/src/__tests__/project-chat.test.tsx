import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { ProjectScreen } from '../screens/ProjectScreen'
import { routeFetch, type Harness } from '../test/liveHarness'
import { PID, projectPageRoutes } from '../test/fixtures/project/wire'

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

/** The window the chat's media query sees: a matchMedia that answers for `(min-width: 981px)`. */
function windowOf(width: number): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(min-width: 981px)' && width >= 981, media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }))
}
afterEach(() => vi.unstubAllGlobals())

describe('ProjectScreen chat', () => {
  it('starts open in a window of 981px or more, where it is a column beside the work', async () => {
    windowOf(1280)
    await renderProject()
    expect(await screen.findByLabelText(/chat with identity/i)).toBeInTheDocument()
  })

  it('starts closed below 981px, where it is a drawer over the work, and its header button opens it', async () => {
    windowOf(768)
    await renderProject()
    expect(screen.queryByLabelText(/chat with identity/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /chat with identity/i }))
    expect(screen.getByLabelText(/chat with identity/i)).toBeInTheDocument()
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
