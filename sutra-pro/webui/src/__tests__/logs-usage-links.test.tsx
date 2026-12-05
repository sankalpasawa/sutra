/** "The ten atoms that cost most" opens a row's team and node INSIDE the app (`#/team/<dept>?agent=<fn>`, `#/agent-org?node=<id>`), never the
 *  old console paths the server still sends in `team_href` / `node_href`. Mounted under a HashRouter, as the app is. */
import { screen, within } from '@testing-library/react'
import { usageLinks } from '../api/logs'
import { atomLogRoutes } from '../test/fixtures/atomLog'
import { closeLogs, openLogs } from '../test/openLogs'

afterEach(closeLogs)

const COSTS = { calls: 9, usd: 0.84, tokens_in: 190000, tokens_out: 42000 }
const REPORT = {
  period: '7d',
  since: null,
  include_stub: false,
  totals: { calls: 15, usd: 1.35, tokens_in: 310000, tokens_out: 72000 },
  providers: [],
  days: [],
  teams: [],
  functions: [],
  purposes: [],
  atoms: [
    // the server's own old-console paths stay in the payload: the client must not read them
    { atom_id: 'j2-x:W-1.a2', dept: 'web-design', fn: 'adaptation', node_id: 'web-design.adaptation', ...COSTS, team_href: '/d/x/', node_href: '/?pane=graph&node=web-design.adaptation' },
    { atom_id: 'j2-x:W-1.a3', dept: 'web-design', fn: null, node_id: null, ...COSTS, team_href: '/d/x/?tab=audit', node_href: null },
  ],
}

describe('usageLinks (pure)', () => {
  it('a function row links its team on that function and its node in the Agent Org', () => {
    expect(usageLinks({ dept: 'web-design', fn: 'adaptation', nodeId: 'web-design.adaptation' })).toEqual({
      team: '/team/web-design?agent=adaptation',
      node: '/agent-org?node=web-design.adaptation',
    })
  })

  it('no function (or one that is not an engine function) links the team alone and has no node link', () => {
    expect(usageLinks({ dept: 'web-design', fn: null, nodeId: 'web-design.x' })).toEqual({ team: '/team/web-design', node: null })
    expect(usageLinks({ dept: 'web-design', fn: '(none)', nodeId: 'web-design.x' })).toEqual({ team: '/team/web-design', node: null })
  })

  it('no team id, no team link; no node id, no node link', () => {
    expect(usageLinks({ dept: null, fn: 'audit', nodeId: 'a.audit' })).toEqual({ team: null, node: '/agent-org?node=a.audit' })
    expect(usageLinks({ dept: 'web-design', fn: 'audit', nodeId: null })).toEqual({ team: '/team/web-design?agent=audit', node: null })
  })
})

describe('the usage table', () => {
  it('links Team and Node to in-app routes and ignores the server hrefs', async () => {
    await openLogs(
      {
        ...atomLogRoutes([], [0]),
        'GET /api/ops/usage?period=7d&include_stub=0': REPORT,
        'GET /api/connectors/status': {},
      },
      { entry: '/logs?tab=usage', hash: true },
    )
    const table = await screen.findByRole('table', { name: 'The ten atoms that cost most' })
    const [withFn, withoutFn] = within(table).getAllByRole('row').slice(1)

    const links = (row: HTMLElement): [string, string | null][] => within(row).getAllByRole('link').map((a) => [a.textContent ?? '', a.getAttribute('href')])
    expect(links(withFn)).toEqual([
      ['Team', '#/team/web-design?agent=adaptation'],
      ['Node', '#/agent-org?node=web-design.adaptation'],
    ])
    expect(links(withoutFn)).toEqual([['Team', '#/team/web-design']])
    // nothing on the page points at the old console
    expect(document.querySelectorAll('a[href^="/d/"], a[href^="/?pane"]')).toHaveLength(0)
  })
})
