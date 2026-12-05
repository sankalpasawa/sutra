import { crumbParts } from '../api/vaultCrumb'

describe('crumbParts', () => {
  it('reads the real server objects', () => {
    const filing = {
      department: { ref: 'web-design', name: 'Web Design' },
      run: { id: 'j2-1', title: 'Take the decisions for me', status: 'done', task_id: 't1' },
      agent: { name: 'identity', agents: [] },
    }
    expect(crumbParts(filing)).toEqual(['Web Design', 'Take the decisions for me', 'identity'])
  })

  it('skips nulls and empties, keeps plain strings', () => {
    expect(crumbParts({ department: { name: 'Web Design' }, run: null, agent: null })).toEqual(['Web Design'])
    expect(crumbParts({ department: 'Web Design', run: 'r1', agent: 'a' })).toEqual(['Web Design', 'r1', 'a'])
    expect(crumbParts({ department: '  ', run: '', agent: undefined })).toEqual([])
  })

  it('never stringifies an object', () => {
    const out = crumbParts({ department: { name: 5 }, run: {}, agent: { name: {} } })
    expect(out).toEqual([])
    expect(crumbParts({ department: {}, run: [], agent: { title: 'x' } }).join(' / ')).not.toContain('[object')
    expect(crumbParts(null)).toEqual([])
    expect(crumbParts('x')).toEqual([])
  })
})
