import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import extras from '../styles/start-extras.css?raw'

/** S02-NEWBTN: the sidebar's New project button is tinted while the New project page is open (deck screens 07 to 09), and
 *  only then. NavLink marks it `active` + aria-current="page"; start-extras.css gives that class the primary nav's selected tint. */

let net: Harness
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

async function openAt(path: string): Promise<HTMLElement> {
  net = routeFetch({
    'GET /api/departments': [],
    'GET /api/needs-you': [],
    'GET /api/sections': { version: 1, sections: [] },
    'GET /api/projects': [],
  })
  render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar />
    </MemoryRouter>,
  )
  const button = screen.getByRole('link', { name: 'New project' })
  await waitFor(() => expect(net.calls().map((c) => `${c.method} ${c.url}`)).toContain('GET /api/projects'))
  return button
}

describe('the sidebar New project button', () => {
  it('is selected on /new', async () => {
    const button = await openAt('/new')
    expect(button).toHaveAttribute('href', '/new')
    expect(button).toHaveClass('newbtn', 'active')
    expect(button).toHaveAttribute('aria-current', 'page')
  })

  it.each(['/', '/attention', '/library'])('is plain on %s', async (path) => {
    const button = await openAt(path)
    expect(button).toHaveClass('newbtn')
    expect(button).not.toHaveClass('active')
    expect(button).not.toHaveAttribute('aria-current')
  })

  it('has a selected tint in the stylesheet: the nav row tint, from tokens', () => {
    const text = extras.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
    expect(text).toContain('.newbtn.active { background: var(--blue-bg); border-color: transparent; color: var(--blue-ink); }')
  })
})
