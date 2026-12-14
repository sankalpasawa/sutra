import { describe, expect, it, vi } from 'vitest'
import { framing, OPENING } from '../three/SystemMapScene'

/** D638: how the Map frames a run. jsdom has no WebGL, so only the framing arithmetic is tested; r3f and drei are stand-ins. */
vi.mock('@react-three/fiber', () => ({ Canvas: () => null, useThree: () => null, useFrame: () => undefined }))
vi.mock('@react-three/drei', () => ({ Line: () => null, MapControls: () => null }))

describe('framing', () => {
  it('shows a small system whole and centred', () => {
    const f = framing(600, 400, 1000, 700, false)
    expect(f.x).toBe(0)
    expect(f.y).toBe(0)
    expect(f.zoom).toBeGreaterThanOrEqual(OPENING.flow.floor)
  })

  it('opens a large system readable, at its top left, where the flow starts', () => {
    const f = framing(4144, 1200, 1000, 600, false)
    expect(f.zoom).toBe(OPENING.flow.floor)
    expect(f.x).toBeCloseTo(-4144 / 2 + (1000 - 48) / OPENING.flow.floor / 2)
    expect(f.y).toBeCloseTo(1200 / 2 - (600 - 48) / OPENING.flow.floor / 2)
  })

  it('Network opens a large system centred, at its readable floor, so the core of functions is in view', () => {
    expect(framing(2696, 908, 760, 600, false, OPENING.network)).toEqual({ x: 0, y: 0, zoom: OPENING.network.floor })
    const small = framing(900, 600, 1000, 700, false, OPENING.network)
    expect(small.x).toBe(0)
    expect(small.zoom).toBeGreaterThanOrEqual(OPENING.network.floor)
  })

  it('Fit all shows the whole of a large system, however small', () => {
    const f = framing(4144, 1200, 1000, 600, true)
    expect(f).toEqual({ x: 0, y: 0, zoom: (1000 - 48) / 4144 })
  })
})
