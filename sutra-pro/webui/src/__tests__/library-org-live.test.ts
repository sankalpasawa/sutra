import { mapOrgChart } from '../api/live'

describe('mapOrgChart', () => {
  it('draws every unit as a node and every parent link as an edge', () => {
    const g = mapOrgChart([
      { id: 'root', kind: 'root', name: 'Root', parent_id: null },
      { id: 'sales', kind: 'department', name: 'Sales', parent_id: 'root' },
      { id: 'emea', kind: 'division', name: 'EMEA', parent_id: 'sales' },
      { id: 'orphan', kind: 'division', name: 'Orphan', parent_id: 'gone' },
    ])
    expect(g.nodes.map((n) => [n.label, n.size])).toEqual([
      ['Root', 1.6],
      ['Sales', 1.2],
      ['EMEA', 0.95],
      ['Orphan', 0.95],
    ])
    expect(g.edges).toEqual([
      { source: 'root', target: 'sales', kind: 'relation' },
      { source: 'sales', target: 'emea', kind: 'relation' },
    ])
  })

  it('is a single node on a fresh install', () => {
    expect(mapOrgChart([{ id: 'root', kind: 'root', name: 'Root', parent_id: null }])).toMatchObject({
      nodes: [{ id: 'root' }],
      edges: [],
    })
  })
})
