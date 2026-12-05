import { agentOrgRoute, isPlanId, isTeamId, libraryRoute, projectRoute, rawRoute, routeOfRef, teamRoute } from '../lib/routes'

describe('teamRoute / projectRoute', () => {
  it('builds the exact team and plan routes', () => {
    expect(teamRoute('web-design')).toBe('/team/web-design')
    expect(teamRoute('web-design', { run: 'j2-1', agent: 'audit' })).toBe('/team/web-design?agent=audit&run=j2-1')
    expect(teamRoute('web-design', { tab: 'files', chat: true })).toBe('/team/web-design?chat=1&tab=files')
    expect(teamRoute('web-design', { chat: false, run: '' })).toBe('/team/web-design')
    expect(projectRoute('prj_0123456789ab')).toBe('/project/prj_0123456789ab')
  })

  it('encodes ids and values with a slash or a space', () => {
    expect(teamRoute('a/b c')).toBe('/team/a%2Fb%20c')
    expect(teamRoute('web-design', { run: 'x y/z' })).toBe('/team/web-design?run=x%20y%2Fz')
    expect(projectRoute('p/q r')).toBe('/project/p%2Fq%20r')
  })
})

describe('routeOfRef decides by id shape', () => {
  it('a team id opens the team page, a plan id the plan page', () => {
    expect(routeOfRef({ projectId: null, deptId: 'web-design' })).toBe('/team/web-design')
    expect(routeOfRef({ deptId: 'web-design' })).toBe('/team/web-design')
    expect(routeOfRef({ projectId: 'prj_0123456789ab', deptId: 'web-design' })).toBe('/project/prj_0123456789ab')
    expect(routeOfRef({ projectId: 'prj_0123456789ab' })).toBe('/project/prj_0123456789ab')
  })

  it('never sends one shape to the other page; neither id valid goes home', () => {
    expect(routeOfRef({ projectId: 'web-design', deptId: null })).toBe('/')
    expect(routeOfRef({ projectId: null, deptId: 'prj_0123456789ab' })).toBe('/')
    expect(routeOfRef({})).toBe('/')
  })
})

describe('the other builders', () => {
  it('agentOrgRoute, libraryRoute, rawRoute give exact strings with sorted keys', () => {
    expect(agentOrgRoute()).toBe('/agent-org')
    expect(agentOrgRoute({ view: 'chart', node: 'web-design.adaptation' })).toBe('/agent-org?node=web-design.adaptation&view=chart')
    expect(agentOrgRoute({ change: 7 })).toBe('/agent-org?change=7')
    expect(libraryRoute({ team: 'web-design', tab: 'catalog' })).toBe('/library?tab=catalog&team=web-design')
    expect(libraryRoute({ q: 'a b', origin: 'agent', page: 2, size: 24 })).toBe('/library?origin=agent&page=2&q=a%20b&size=24')
    expect(libraryRoute()).toBe('/library')
    expect(rawRoute({ team: 'web-design', run: 'j2-1' })).toBe('/raw?run=j2-1&team=web-design')
    expect(rawRoute()).toBe('/raw')
  })
})

describe('id guards', () => {
  it('isPlanId and isTeamId accept only their own shape', () => {
    expect(isPlanId('prj_0123456789ab')).toBe(true)
    expect(isPlanId('prj_0123456789abcd')).toBe(false)
    expect(isPlanId('prj_xyz')).toBe(false)
    expect(isPlanId('web-design')).toBe(false)
    expect(isTeamId('web-design')).toBe(true)
    expect(isTeamId('prj_0123456789ab')).toBe(false)
    expect(isTeamId('A')).toBe(false)
    expect(isTeamId(undefined)).toBe(false)
  })
})
