import { mapStatus } from '../api/live'

describe('mapStatus', () => {
  it('maps the backend ProjectStatus vocabulary to the 3 sidebar dots', () => {
    // running family (green)
    expect(mapStatus('running', false)).toBe('running')
    expect(mapStatus('planning', false)).toBe('running')
    expect(mapStatus('reviewing', false)).toBe('running')
    // attention family (amber)
    expect(mapStatus('awaiting_approval', false)).toBe('attention')
    expect(mapStatus('running', true)).toBe('attention') // paused wins
    // idle / terminal family (grey)
    expect(mapStatus('done', false)).toBe('idle')
    expect(mapStatus('done_with_open_items', false)).toBe('idle')
    expect(mapStatus('stopped', false)).toBe('idle')
    expect(mapStatus('failed', false)).toBe('idle')
  })
})
