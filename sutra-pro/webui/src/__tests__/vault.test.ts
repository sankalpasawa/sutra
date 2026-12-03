import { parseNote, slugifyTarget } from '../lib/wikilinks'
import { layout3D } from '../three/layout'
import type { GraphData } from '../api/types'

describe('parseNote', () => {
  it('parses text, wikilinks (with alias) and tags', () => {
    expect(parseNote('see [[money-movement]] and [[recon-check|the recon]] #q3')).toEqual([
      { type: 'text', value: 'see ' },
      { type: 'wikilink', target: 'money-movement', alias: 'money-movement' },
      { type: 'text', value: ' and ' },
      { type: 'wikilink', target: 'recon-check', alias: 'the recon' },
      { type: 'text', value: ' ' },
      { type: 'tag', value: '#q3' },
    ])
  })

  it('returns a single text token when there is no markup', () => {
    expect(parseNote('just words')).toEqual([{ type: 'text', value: 'just words' }])
  })
})

describe('slugifyTarget', () => {
  it('lowercases and dashes spaces', () => {
    expect(slugifyTarget('Money Movement')).toBe('money-movement')
  })
})

describe('layout3D', () => {
  const data: GraphData = {
    nodes: [
      { id: 'a', label: 'a', color: '#000' },
      { id: 'b', label: 'b', color: '#000' },
      { id: 'c', label: 'c', color: '#000' },
    ],
    edges: [{ source: 'a', target: 'b' }],
  }

  it('gives every node a finite 3D position', () => {
    const pos = layout3D(data)
    for (const n of data.nodes) {
      expect(pos[n.id]).toHaveLength(3)
      expect(pos[n.id].every((v) => Number.isFinite(v))).toBe(true)
    }
  })

  it('is deterministic for the same input', () => {
    expect(layout3D(data)).toEqual(layout3D(data))
  })
})
