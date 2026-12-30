/** The movements of a face: it reads, it types, or it works at a thread, each at work and waiting. */
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Face } from '../components/ui/Face'
import { ROUND, pose } from '../lib/faces'
import type { Move, Pose } from '../lib/faces'
import { setMotion } from '../lib/theme'

const MOVES: Move[] = ['read', 'type', 'thread']
const STEP = 30
const round = (move: Move, working: boolean): Pose[] => Array.from({ length: ROUND / STEP + 1 }, (_, i) => pose(move, i * STEP, working))
const parts = Object.keys(pose('read', 0, true)) as Array<keyof Pose>

describe.each(MOVES.flatMap((move) => [true, false].map((working) => [move, working ? 'at work' : 'waiting', working] as const)))('%s, %s', (move, _, working) => {
  const all = round(move, working)

  it('moves, and its round ends where it began', () => {
    expect(parts.filter((p) => new Set(all.map((x) => x[p])).size > 1)).not.toEqual([])
    for (const p of parts) expect(all.at(-1)![p], p).toBeCloseTo(all[0]![p], 6)
  })

  it('never jumps', () => {
    for (const p of parts) for (let i = 1; i < all.length; i++) expect(Math.abs(all[i]![p] - all[i - 1]![p]), `${p} at ${i * STEP} ms`).toBeLessThan(2)
  })
})

it('no two of the six look alike', () => {
  const six = MOVES.flatMap((move) => [true, false].map((working) => JSON.stringify(round(move, working))))
  expect(new Set(six).size).toBe(6)
})

describe('a face on a page', () => {
  const animate = vi.fn(() => ({ cancel: vi.fn() }))
  beforeEach(() => {
    animate.mockClear()
    Object.assign(SVGElement.prototype, { animate })
    setMotion('all')
  })
  afterEach(() => {
    cleanup()
    delete (SVGElement.prototype as { animate?: unknown }).animate
    setMotion('system')
  })

  it.each([
    ['at work', <Face key="a" kind="audit" size={32} state="work" move="read" />, 4],
    ['waiting, with its thread', <Face key="b" kind="identity" size={56} state="wait" move="thread" />, 5],
    ['small, beside words', <Face key="c" kind="builder" size={24} state="work" move="type" />, 0],
    ['with nothing to do', <Face key="d" kind="builder" size={56} state="idle" move="type" />, 0],
    ['shown a second time on the page', <Face key="e" kind="builder" size={56} state="work" />, 0],
  ])('%s: so many parts of it move', (_, face, moving) => {
    render(face)
    expect(animate).toHaveBeenCalledTimes(moving)
  })

  it('stands still when the owner wants less movement', () => {
    setMotion('little')
    render(<Face kind="audit" size={32} state="work" move="read" />)
    expect(animate).not.toHaveBeenCalled()
  })
})
