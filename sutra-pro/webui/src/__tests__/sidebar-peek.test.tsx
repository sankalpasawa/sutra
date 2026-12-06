/** The collapsed rail peeks (deck 02): the pointer resting on the rail's left edge, or the keyboard entering the rail, floats the full
 *  sidebar over the page; "Keep sidebar open" makes it the sidebar for good; Escape, leaving it, or opening a page closes it.
 *
 *  The served app is stubbed with the live harness; the delays are driven with fake timers started AFTER the first reads
 *  have landed (the harness's promises need real ones). */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Sidebar, PEEK_CLOSE_MS, PEEK_OPEN_MS } from '../components/shell/Sidebar'
import { sectionsStore } from '../hooks/useSections'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import shellCss from '../styles/shell.css?raw'

let net: Harness

async function mountRail(): Promise<void> {
  net = routeFetch({
    'GET /api/departments': [],
    'GET /api/needs-you': [],
    'GET /api/projects': [],
    'GET /api/sections': { version: 2, sections: [], archived_teams: [] },
  })
  render(
    <MemoryRouter initialEntries={['/vault']}>
      <Sidebar compact />
      <Routes>
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('button', { name: 'Expand sidebar' })
  await waitFor(() => expect(net.calls().length).toBeGreaterThanOrEqual(4))
  await act(() => sectionsStore.settled())
}

const rail = (): HTMLElement => screen.getByRole('navigation', { name: 'Projects and sections' })
const onEdge = (): void => void fireEvent.mouseMove(rail(), { clientX: 3 }) // jsdom's rail starts at x = 0
const offEdge = (): void => void fireEvent.mouseMove(rail(), { clientX: 40 })
const peekPanel = (): HTMLElement | null => screen.queryByRole('navigation', { name: 'Projects and sections (peeking)' })
const advance = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  const stray = net.unmatched()
  net.restore()
  vi.restoreAllMocks()
  expect(stray).toEqual([])
})

describe('the rail peeks', () => {
  it('is the 68px rail with no sidebar panel until the pointer rests on its left edge', async () => {
    await mountRail()
    expect(rail()).toHaveClass('collapsed')
    expect(peekPanel()).toBeNull()
  })

  it('the pointer resting on the left edge brings the full sidebar out after a short delay', async () => {
    await mountRail()
    vi.useFakeTimers()
    onEdge()
    advance(PEEK_OPEN_MS - 1)
    onEdge() // moving about on the edge does not start the wait again
    expect(peekPanel()).toBeNull() // not yet: passing over the edge is not resting on it
    advance(1)
    const panel = peekPanel()
    expect(panel).not.toBeNull()
    expect(within(panel as HTMLElement).getByText('New project')).toBeInTheDocument()
    expect(within(panel as HTMLElement).getByRole('searchbox', { name: 'Find a project' })).toBeInTheDocument()
    expect(within(panel as HTMLElement).getByRole('button', { name: 'Keep sidebar open' })).toBeInTheDocument()
    expect(rail()).toHaveClass('collapsed') // the rail keeps its place under it
  })

  it('a pointer that passes over the edge and leaves brings nothing out', async () => {
    await mountRail()
    vi.useFakeTimers()
    onEdge()
    advance(PEEK_OPEN_MS - 50)
    fireEvent.mouseLeave(rail())
    advance(PEEK_OPEN_MS * 2)
    expect(peekPanel()).toBeNull()
  })

  it('the pointer anywhere but the left edge of the rail brings nothing out (it is the rail\'s icons there)', async () => {
    await mountRail()
    vi.useFakeTimers()
    offEdge()
    advance(PEEK_OPEN_MS * 3)
    expect(peekPanel()).toBeNull()
    onEdge()
    advance(PEEK_OPEN_MS - 50)
    offEdge() // slid off the edge before the wait was up
    advance(PEEK_OPEN_MS)
    expect(peekPanel()).toBeNull()
  })

  it('the keyboard entering the rail brings it out at once, no delay', async () => {
    await mountRail()
    fireEvent.focus(screen.getByRole('link', { name: /New project/ }))
    expect(peekPanel()).not.toBeNull()
  })

  it('a mouse press that focuses a rail button is a click, not the keyboard arriving: no peek', async () => {
    await mountRail()
    const button = screen.getByRole('button', { name: 'Expand sidebar' })
    fireEvent.mouseDown(button)
    fireEvent.focus(button)
    expect(peekPanel()).toBeNull()
  })

  it('Escape closes it and puts the keyboard back on the rail button', async () => {
    await mountRail()
    fireEvent.focus(screen.getByRole('link', { name: /New project/ }))
    const panel = peekPanel() as HTMLElement
    within(panel).getByRole('button', { name: 'Keep sidebar open' }).focus()
    fireEvent.keyDown(panel, { key: 'Escape' })
    expect(peekPanel()).toBeNull()
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveFocus()
  })

  it('leaving it closes it after a moment, and coming back in time keeps it', async () => {
    await mountRail()
    vi.useFakeTimers()
    onEdge()
    advance(PEEK_OPEN_MS)
    const panel = peekPanel() as HTMLElement
    fireEvent.mouseLeave(panel)
    advance(PEEK_CLOSE_MS - 1)
    fireEvent.mouseEnter(panel)
    advance(PEEK_CLOSE_MS * 2)
    expect(peekPanel()).not.toBeNull()
    fireEvent.mouseLeave(panel)
    advance(PEEK_CLOSE_MS)
    expect(peekPanel()).toBeNull()
  })

  it('"Keep sidebar open" makes it the sidebar for good: no rail, no peek, the collapse button back', async () => {
    await mountRail()
    fireEvent.focus(screen.getByRole('link', { name: /New project/ }))
    fireEvent.click(within(peekPanel() as HTMLElement).getByRole('button', { name: 'Keep sidebar open' }))
    expect(peekPanel()).toBeNull()
    expect(rail()).not.toHaveClass('collapsed')
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument()
  })

  it('opening a page from the peek closes it', async () => {
    await mountRail()
    fireEvent.focus(screen.getByRole('link', { name: /New project/ }))
    fireEvent.click(within(peekPanel() as HTMLElement).getByRole('link', { name: /Library/ }))
    await waitFor(() => expect(peekPanel()).toBeNull())
  })

  it('slides in only when the person has not asked for reduced motion', () => {
    const css = shellCss.replace(/\/\*[\s\S]*?\*\//g, '')
    const blocks = [...css.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}/g)]
    const mine = blocks.find((m) => m[1].includes('.sidebar-peek'))
    expect(mine?.[1]).toContain('animation')
    // and nowhere outside the no-preference blocks
    const outside = blocks.reduce((rest, m) => rest.replace(m[0], ''), css)
    expect(outside).not.toMatch(/\.sidebar-peek\s*\{[^}]*animation/)
  })
})
