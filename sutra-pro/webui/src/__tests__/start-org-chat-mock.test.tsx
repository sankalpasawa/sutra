/** The Start screen's org conversation with no backend (vite dev / tests, LIVE off).
 *
 *  This file does NOT mock ../api/config, so LIVE is its real value. The one chat component has to
 *  show the org thread from the handed-in fallback, send locally, and open NO network — RULE 1 and
 *  the "never spend model quota" rule. A fetch spy proves it.
 */
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LIVE } from '../api/config'
import { orgChatFallback } from '../api/orgChat'
import { StartScreen } from '../screens/StartScreen'

const fetchSpy = vi.fn(() => Promise.reject(new Error('no network in the mock path')))

beforeEach(() => {
  fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => vi.unstubAllGlobals())

const atStart = (): void => {
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
}

describe('Start org conversation (no backend / !LIVE)', () => {
  it('runs in mock mode in tests', () => {
    expect(LIVE).toBe(false)
  })

  it('shows the org fallback thread on the shared chat component, with no network', () => {
    atStart()
    expect(screen.getByRole('complementary', { name: /chat with company/i })).toBeInTheDocument()
    expect(screen.getByText(orgChatFallback()[0].text)).toBeInTheDocument()
    // the one read the output pick makes (GET /api/engine/settings); nothing else, and no write
    expect((fetchSpy.mock.calls as unknown[][]).map((c) => c[0])).toEqual(['/api/engine/settings'])
  })

  it('appends the owner line locally and clears the box, with no POST', () => {
    atStart()
    const box = screen.getByRole('textbox', { name: /message company/i })
    fireEvent.change(box, { target: { value: 'ship the landing page' } })
    fireEvent.submit(box.closest('form')!)

    expect(screen.getByText('ship the landing page')).toBeInTheDocument()
    expect((box as HTMLTextAreaElement).value).toBe('')
    // the one read the output pick makes (GET /api/engine/settings); nothing else, and no write
    expect((fetchSpy.mock.calls as unknown[][]).map((c) => c[0])).toEqual(['/api/engine/settings'])
  })

  it('keeps the brief composer and the conversation apart', () => {
    atStart()
    // the one-shot "what should we make" box is still its own control above the conversation
    expect(screen.getByRole('textbox', { name: /describe what to make/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument()
  })
})
