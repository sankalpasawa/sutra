/** The Agent Org team cards open the team's own page inside the app (/team/<id>), never the old server page (/d/<id>/).
 *  Every fetch is the harness stub: an exact "METHOD /path?query" table that throws on any other URL. */
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { TeamCards } from '../components/org/TeamCards'
import { routeFetch, type Harness } from '../test/liveHarness'
import { DEPARTMENTS_FIXTURE, NEEDS_FIXTURE } from '../test/fixtures/orgTeams'

function Where(): JSX.Element {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}

let harness: Harness
afterEach(() => {
  cleanup()
  harness.restore()
})

// The team list is one shared store (a module singleton), so the fixture is the same in every test of this file.
const DEPARTMENTS = [
  ...DEPARTMENTS_FIXTURE,
  { id: 'web-design', name: 'sutra-pulse', purpose: 'Design', node_status: 'idle', last_status: 'stopped', session_id: 'cs_dept_web-design', functions: [] },
]

function mount(): void {
  harness = routeFetch({ 'GET /api/departments': DEPARTMENTS, 'GET /api/needs-you': NEEDS_FIXTURE })
  render(
    <MemoryRouter initialEntries={['/agent-org']}>
      <TeamCards />
      <Where />
    </MemoryRouter>,
  )
}

describe('the Agent Org team cards', () => {
  it('a card is a router link to /team/<id>; no anchor in the card list points at /d/', async () => {
    mount()
    const card = await screen.findByRole('link', { name: /^sutra-pulse, Not started yet\./ })
    expect(card.getAttribute('href')).toBe('/team/web-design')
    expect(card.getAttribute('data-dept')).toBe('web-design')
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/team/growth', '/team/ops', '/team/web-design'])
    expect(document.querySelectorAll('a[href^="/d/"]')).toHaveLength(0)
    expect(harness.unmatched()).toEqual([])
  })

  it('clicking the card goes to the team page in the app', async () => {
    mount()
    fireEvent.click(await screen.findByRole('link', { name: /^sutra-pulse, Not started yet\./ }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/team/web-design'))
  })

  it('the name carries its full text as its title, so a name cut with an ellipsis can still be read', async () => {
    mount()
    const card = await screen.findByRole('link', { name: /^sutra-pulse, Not started yet\./ })
    expect(card.querySelector('b.orgname')?.getAttribute('title')).toBe('sutra-pulse')
    expect(harness.unmatched()).toEqual([])
  })

  it('still shows the purpose and the five agents of a team (the card lost nothing but the old link)', async () => {
    mount()
    const growth = await screen.findByRole('link', { name: /^Growth, Needs your answer\./ })
    expect(growth.textContent).toContain('Bring Sutra Pro to the people who need it')
    expect(growth.textContent).toContain('Nora, checks the work')
  })
})
