import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { routeFetch, type Harness } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'
import { planGroups } from '../screens/team/phase'
import { partPhases } from '../screens/team/partPhases'
import type { TeamState } from '../api/teamRun'

/* The team page's parts in phases, and the state tag on every part card (number, owner, state). Phases are only what the parts really tell apart:
 * the design documents, and what is built from them. */

const part = (o: Record<string, unknown>) => ({ sec: 's', name: 'Part', doc: 'site', kind: 'writer', person: 'mira', st: 'next', fixing: false, fixes: 0, workflows: ['W-1'], ...o })
const withParts = (parts: unknown[], over: Record<string, unknown> = {}) => ({
  ...fixture,
  studio: { schema: 'studio/1', parts, stream: [], qsec: null, done: parts.filter((p) => (p as { st: string }).st === 'done').length, total: parts.length },
  ...over,
})
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'

describe('partPhases', () => {
  const stateOf = (docset: string[], docs: string[]): TeamState =>
    ({ docset, parts: docs.map((d, i) => ({ sec: `s${i}`, name: `P${i}`, doc: d, kind: 'writer', person: 'mira', st: 'next', fixing: false, fixes: 0, workflows: [] })) }) as unknown as TeamState

  it('a run with no design documents is one phase with no heading', () => {
    const ph = partPhases(planGroups(stateOf([], ['site', 'site'])))
    expect(ph.map((p) => [p.key, p.label, p.groups.length])).toEqual([['all', '', 1]])
  })

  it('a run that writes documents has "Design documents" (PRD, HLD, LLD, in that order) and then "The page"', () => {
    const ph = partPhases(planGroups(stateOf(['prd', 'hld', 'lld'], ['site', 'lld', 'prd', 'hld'])))
    expect(ph.map((p) => [p.key, p.label, p.groups.map((g) => g.key)])).toEqual([
      ['docs', 'Design documents', ['prd', 'hld', 'lld']],
      ['page', 'The page', ['site']],
    ])
  })

  it('a phase with no part is left out, and no parts is no phase', () => {
    expect(partPhases(planGroups(stateOf(['prd'], ['prd']))).map((p) => p.key)).toEqual(['docs'])
    expect(partPhases([])).toEqual([])
  })
})

describe('the team page with design documents', () => {
  let h: Harness | null = null
  afterEach(() => {
    cleanup()
    h?.restore()
    h = null
  })
  const mount = () =>
    render(
      <MemoryRouter initialEntries={['/team/web-design']}>
        <Routes>
          <Route path="/team/:deptId" element={<TeamScreen />} />
        </Routes>
      </MemoryRouter>,
    )

  it('puts the phase heading over the cards and over the plan, and a state tag on every card', async () => {
    const parts = [
      part({ sec: 'a', name: 'Problem', doc: 'prd', st: 'done', person: 'mira' }),
      part({ sec: 'b', name: 'Components', doc: 'hld', st: 'doing', person: 'kabir' }),
      part({ sec: 'c', name: 'Hero', doc: 'site', st: 'ask', person: 'dev' }),
      part({ sec: 'd', name: 'Footer', doc: 'site', st: 'bad', person: 'dev' }),
      part({ sec: 'e', name: 'Menu', doc: 'site', st: 'doing', fixing: true, person: 'dev' }),
      part({ sec: 'f', name: 'Contact', doc: 'site', st: 'next', person: 'dev' }),
    ]
    h = routeFetch({
      'GET /api/departments/web-design': { id: 'web-design', name: 'sutra-pulse' },
      [STATE]: withParts(parts, { docset: ['prd', 'hld'], status: 'running' }),
      [ARTS]: { deliverables: [], records: [] },
    })
    mount()
    await screen.findByRole('heading', { level: 1 })
    const main = screen.getByRole('tabpanel')
    expect(within(main).getAllByRole('heading', { level: 3 }).map((e) => e.textContent)).toEqual(['Design documents', 'The page'])
    expect(within(main).getAllByRole('heading', { level: 4 }).map((e) => e.textContent)).toEqual(['Product requirements', 'High-level design'])
    // the part cards only: the tab's other buttons (the Templates disclosure, D803) are not parts
    const cards = Array.from(main.querySelectorAll<HTMLElement>('button.team-part'))
    expect(cards.map((c) => c.querySelector('.team-state')?.textContent?.replace('✓ ', ''))).toEqual(['Done', 'Working', 'Needs you', 'Failed', 'Fixing', 'Next'])
    expect(cards.map((c) => c.querySelector('.team-part-n')?.textContent)).toEqual(['01', '02', '03', '04', '05', '06'])
    const rail = screen.getByRole('heading', { name: /^The plan/ }).closest('section') as HTMLElement
    expect(within(rail).getAllByRole('heading', { level: 3 }).map((e) => e.textContent)).toEqual(['Design documents', 'The page'])
  })
})
