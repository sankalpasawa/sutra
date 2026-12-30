/** "Save as a recipe" on finished work of one team: what the editor opens with. The buttons are in team-header-menu.test.tsx and save-as-recipe-buttons.test.tsx. */
import { afterEach, describe, expect, it } from 'vitest'
import { draftOfRun } from '../screens/recipes/fromRun'
import { recipeDraftFrom } from '../api/recipeDraft'
import { formProblems } from '../screens/recipes/words'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

const RUN = 'j2-20261230-101500-aaaa'
const flow = (id: string, name: string, more: object = {}): object => ({ id, name, status: 'done', ...more })
const map = (workflows: object[], groups: object[] = []): object => ({ schema: 'map/1', nodes: [], edges: [], workflows, groups, status: { state: 'Done' } })
const state = (goal: object): object => ({ status: 'waiting', goal, chat: [] })
const GOAL = { statement: 'A page with the pay of a month.', done_when: ['Every teacher is on it', 'It costs less than $5'] }

let h: Harness | null = null
afterEach(() => {
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})

describe('a recipe of one run', () => {
  it('has what the run was for, the pieces of work that count as its steps, and what was asked for', async () => {
    const flows = [
      flow('W-1', 'Read the hours'),
      flow('W-2', 'Work out the pay', { status: 'superseded', later: 'W-5' }),
      flow('W-3', 'The page'),
      flow('W-4', 'The page to print'),
      flow('W-5', 'Work out the pay by teacher', { revises: 'W-2' }),
    ]
    h = routeFetch({
      'GET /api/chart/standing': [{ id: 'other', project_id: 'prj_a', project_title: 'A plan' }, { id: 'pay' }],
      [`GET /api/map?dept=pay&run=${RUN}`]: map(flows, [{ id: 'C-1', name: 'The pages', workflow: 'W-3', holds: ['W-3', 'W-4'] }]),
      [`GET /api/state?dept=pay&since=0&run=${RUN}`]: state(GOAL),
    })
    const draft = await draftOfRun('pay', 'Teacher pay', RUN)
    expect(draft).toEqual({
      title: 'Teacher pay',
      body: { overview: 'A page with the pay of a month.', procedure: ['Read the hours', 'Work out the pay by teacher', 'The pages'], specifications: ['Every teacher is on it', 'It costs less than $$5'], advice: [], forbidden: [], needs: [] },
      draft: true,
    })
    // the editor can save it as it is: "$5" alone would stand for a fifth answer
    expect(formProblems(recipeDraftFrom({ recipeDraft: draft })!.form)).toEqual({})
  })

  it('names the workflows themselves where the map gathers more than 40 of them by the kind of their work', async () => {
    const many = Array.from({ length: 44 }, (_, i) => flow(`W-${i + 1}`, `Part ${i + 1}`, { stage: i % 2 ? 'design' : 'build' }))
    h = routeFetch({ 'GET /api/chart/standing': [], 'GET /api/map?dept=pay': map(many), 'GET /api/state?dept=pay&since=0': state(GOAL) })
    expect([...(await draftOfRun('pay', 'Teacher pay')).body.procedure].sort()).toEqual(many.map((w) => (w as { name: string }).name).sort())
  })

  it('that several teams shared is made on the server, with the teams as its steps', async () => {
    const made = { title: 'A plan', body: {}, draft: true }
    h = routeFetch({ 'GET /api/chart/standing': [{ id: 'pay', project_id: 'prj_b', project_title: 'A plan' }], 'POST /api/projects/prj_b/save-as-recipe': made })
    expect(await draftOfRun('pay', 'Teacher pay')).toEqual(made)
  })

  it('that the team did alone before the project has its own steps, and a run that is a step of the project speaks for the project', async () => {
    const made = { title: 'Website', body: {}, draft: true }
    h = routeFetch({
      'GET /api/chart/standing': [{ id: 'pay', project_id: 'prj_b', project_title: 'Website' }],
      'GET /api/projects/prj_b': { project: { id: 'prj_b' }, nodes: [{ id: 'nd_1', dept_id: 'pay', run_id: 'j2-20261230-120000-bbbb' }] },
      [`GET /api/map?dept=pay&run=${RUN}`]: map([flow('W-1', 'Work out the pay')]),
      [`GET /api/state?dept=pay&since=0&run=${RUN}`]: state(GOAL),
      'POST /api/projects/prj_b/save-as-recipe': made,
    })
    expect((await draftOfRun('pay', 'Teacher pay', RUN)).body.procedure).toEqual(['Work out the pay'])
    expect(await draftOfRun('pay', 'Teacher pay', 'j2-20261230-120000-bbbb')).toEqual(made)
  })
})
