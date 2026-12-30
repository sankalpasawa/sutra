/** "The ten atoms that cost most" opens a row's team and node INSIDE the app (`#/team/<dept>?side=agent&of=<fn>`, `#/agent-org?node=<id>`), never the
 *  old console paths the server still sends in `team_href` / `node_href`. */
import { usageLinks } from '../api/logs'

describe('usageLinks (pure)', () => {
  it('a function row links its team on that function and its node in the Agent Org', () => {
    expect(usageLinks({ dept: 'web-design', fn: 'adaptation', nodeId: 'web-design.adaptation' })).toEqual({
      team: '/team/web-design?of=adaptation&side=agent',
      node: '/agent-org?node=web-design.adaptation',
    })
  })

  it('no function (or one that is not an engine function) links the team alone and has no node link', () => {
    expect(usageLinks({ dept: 'web-design', fn: null, nodeId: 'web-design.x' })).toEqual({ team: '/team/web-design', node: null })
    expect(usageLinks({ dept: 'web-design', fn: '(none)', nodeId: 'web-design.x' })).toEqual({ team: '/team/web-design', node: null })
  })

  it('no team id, no team link; no node id, no node link', () => {
    expect(usageLinks({ dept: null, fn: 'audit', nodeId: 'a.audit' })).toEqual({ team: null, node: '/agent-org?node=a.audit' })
    expect(usageLinks({ dept: 'web-design', fn: 'audit', nodeId: null })).toEqual({ team: '/team/web-design?of=audit&side=agent', node: null })
  })
})
