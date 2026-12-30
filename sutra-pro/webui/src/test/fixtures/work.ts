/** Wire-shaped Work rows, tags and a summary for the live harness (`../liveHarness`). Test-only.
 *
 *  GET /api/work rows: WorkService.items (sutra_app/orchestrator/work.py), newest first; a task's row also has `dept`.
 *  GET /api/projects/{id}/summary: WorkService.summary (the same file). */

const row = (over: Record<string, unknown>): Record<string, unknown> => ({
  team: '',
  request: '',
  started_at: over.created_at,
  ended_at: null,
  usd: null,
  tags: [],
  ...over,
})

/** Six rows, newest first: three tasks (teams `web`, `sales`, `ops`) and three projects (plan ids). */
export const SIX = [
  row({
    kind: 'project',
    id: 'prj_a1b2c3d4e5f6',
    title: 'Gmail to Slack digest agent',
    status: 'running',
    status_word: 'Working',
    created_at: '2026-12-04T09:12:00Z',
    tags: ['digest', 'weekly'],
    link: '/p/prj_a1b2c3d4e5f6',
  }),
  row({
    kind: 'task',
    id: 'tsk_3f9a1c2b7d10',
    title: 'Write the menu for my cafe',
    status: 'done',
    status_word: 'Done',
    team: 'Web',
    dept: 'web',
    request: 'A menu for the cafe with six dishes. Prices in euro.',
    usd: 1.4,
    created_at: '2026-12-03T16:40:00Z',
    ended_at: '2026-12-03T16:58:00Z',
    tags: ['cafe'],
    link: '/d/web/',
  }),
  row({
    kind: 'project',
    id: 'prj_0a1b2c3d4e5f',
    title: 'Q3 pricing website',
    status: 'awaiting_approval',
    status_word: 'Waiting for your answer',
    created_at: '2026-12-02T11:05:00Z',
    tags: ['pricing'],
    link: '/p/prj_0a1b2c3d4e5f',
  }),
  row({
    kind: 'task',
    id: 'tsk_8b2e44d0a6c1',
    title: 'Quote for the wedding',
    status: 'waiting_user',
    status_word: 'Waiting for your answer',
    team: 'Sales',
    dept: 'sales',
    created_at: '2026-12-01T10:20:00Z',
    link: '/d/sales/',
  }),
  row({
    kind: 'project',
    id: 'prj_ffeeddccbbaa',
    title: 'Onboarding flow spec',
    status: 'done_with_open_items',
    status_word: 'Done, with some things left open',
    open_points: 2,
    created_at: '2026-11-28T14:00:00Z',
    ended_at: '2026-11-28T15:12:00Z',
    tags: ['cafe', 'spec'],
    link: '/p/prj_ffeeddccbbaa',
  }),
  row({
    kind: 'task',
    id: 'tsk_c01d5e9f2a33',
    title: 'Tidy the shared drive',
    status: 'crashed',
    status_word: 'Did not finish',
    team: 'Ops',
    dept: 'ops',
    request: 'Tidy the shared drive. Put what is older than a year in one folder.',
    created_at: '2026-11-25T08:30:00Z',
    ended_at: '2026-11-25T08:41:00Z',
    link: '/d/ops/',
  }),
]

/** GET /api/work/count over SIX. */
export const COUNTED = { total: 6, states: { live: 1, ask: 2, done: 2, stopped: 1 }, usd: 1.4, since: '2026-11-25T08:30:00Z' }

/** GET /api/work/tags over SIX, most used first. */
export const TAGS = [
  { tag: 'cafe', count: 2 },
  { tag: 'digest', count: 1 },
  { tag: 'pricing', count: 1 },
  { tag: 'spec', count: 1 },
  { tag: 'weekly', count: 1 },
]

/** GET /api/projects/prj_ffeeddccbbaa/summary: "Onboarding flow spec". */
export const SUMMARY = {
  project_id: 'prj_ffeeddccbbaa',
  title: 'Onboarding flow spec',
  status: 'done_with_open_items',
  status_word: 'Done, with some things left open',
  calls: 14,
  usd: 3.25,
  minutes: 72,
  steps: [
    { name: 'Research the sign-up steps', role: 'worker', state: 'done', state_word: 'Done', tries: 1, calls: 5, usd: 1.1, why: '' },
    { name: 'Write the flow spec', role: 'worker', state: 'done', state_word: 'Done', tries: 2, calls: 7, usd: 1.65, why: '' },
    { name: 'The reviewer', role: 'reviewer', state: 'failed', state_word: 'Did not finish', tries: 1, calls: 2, usd: 0.5, why: 'the spec has no error states' },
  ],
  questions: 2,
  answered_by_sutra: 1,
  scope_notices: 0,
  retries: 1,
  stop_reason: '',
  lines: [
    'It finished, but some steps did not.',
    'It used 14 credits and about $3.25, over about 72 minutes from the first start to the end (any time the computer slept or Sutra was closed is in that).',
    'Write the flow spec was tried again after a failure (1 extra try).',
    'You were asked 2 questions and Sutra answered 1 for you.',
    'The reviewer got stuck: the spec has no error states',
  ],
}
