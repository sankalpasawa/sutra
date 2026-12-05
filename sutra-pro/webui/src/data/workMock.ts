/** The Work list's sample data, for vite dev and tests ONLY (no live backend). The served app never reads it: useWork
 *  calls the real /api/work there and shows an empty or error state on failure. The rows are shaped like
 *  GET /api/work (WorkService.items, sutra_app/orchestrator/work.py) and go through the same mappers as live rows.
 *  Project ids match the other mock projects, so a row opens a mock project page in dev. */
import { mapWorkItems, mapWorkSummary, mergeStatuses, normalizeTag } from '../api/work'
import type { WorkFilter, WorkItem, WorkItemOut, WorkSummary, WorkSummaryOut, WorkTag } from '../api/work'

const ROWS: WorkItemOut[] = [
  {
    kind: 'project',
    id: 'gmail-slack',
    title: 'Gmail to Slack digest agent',
    status: 'running',
    status_word: 'Working',
    team: '',
    created_at: '2026-12-04T09:12:00Z',
    ended_at: null,
    tags: ['digest', 'weekly'],
    link: '/p/gmail-slack',
  },
  {
    kind: 'task',
    id: 'tsk_3f9a1c2b7d10',
    title: 'Write the menu for my cafe',
    status: 'done',
    status_word: 'Done',
    team: 'Web',
    created_at: '2026-12-03T16:40:00Z',
    ended_at: '2026-12-03T16:58:00Z',
    tags: ['cafe'],
    link: '/d/web/',
  },
  {
    kind: 'project',
    id: 'q3-pricing',
    title: 'Q3 pricing website',
    status: 'awaiting_approval',
    status_word: 'Waiting for your answer',
    team: '',
    created_at: '2026-12-02T11:05:00Z',
    ended_at: null,
    tags: ['pricing'],
    link: '/p/q3-pricing',
  },
  {
    kind: 'task',
    id: 'tsk_8b2e44d0a6c1',
    title: 'Quote for the wedding',
    status: 'waiting_user',
    status_word: 'Waiting for your answer',
    team: 'Sales',
    created_at: '2026-12-01T10:20:00Z',
    ended_at: null,
    tags: [],
    link: '/d/sales/',
  },
  {
    kind: 'project',
    id: 'onboarding',
    title: 'Onboarding flow spec',
    status: 'done_with_open_items',
    status_word: 'Done, with some things left open',
    team: '',
    created_at: '2026-11-28T14:00:00Z',
    ended_at: '2026-11-28T15:12:00Z',
    tags: ['cafe', 'spec'],
    link: '/p/onboarding',
  },
  {
    kind: 'task',
    id: 'tsk_c01d5e9f2a33',
    title: 'Tidy the shared drive',
    status: 'crashed',
    status_word: 'Did not finish',
    team: 'Ops',
    created_at: '2026-11-25T08:30:00Z',
    ended_at: '2026-11-25T08:41:00Z',
    tags: [],
    link: '/d/ops/',
  },
]

const SUMMARY: WorkSummaryOut = {
  project_id: 'onboarding',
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

export function mockWorkItems(): WorkItem[] {
  return mapWorkItems(ROWS)
}

export function mockWorkSummary(projectId: string): WorkSummary {
  const row = ROWS.find((r) => r.kind === 'project' && r.id === projectId)
  return mapWorkSummary({ ...SUMMARY, project_id: projectId, title: row?.title ?? SUMMARY.title })
}

/** The server's filter (work.py:71-131) over the sample rows: every word in the title, the tag, the raw status. */
export function filterWork(items: WorkItem[], filter: WorkFilter): WorkItem[] {
  const words = filter.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8)
  const tag = normalizeTag(filter.tag)
  return items.filter(
    (i) =>
      (!tag || i.tags.includes(tag)) &&
      (!filter.status || i.status === filter.status) &&
      words.every((w) => i.title.toLowerCase().includes(w)),
  )
}

/** Every tag in use with its count, most used first (work.py:135). */
export function tagVocabulary(items: WorkItem[]): WorkTag[] {
  const counts = new Map<string, number>()
  for (const i of items) for (const t of i.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/** One synchronous "answer" over the sample rows, shaped like what useWork keeps from the live reads. */
export function mockWorkList(all: WorkItem[], filter: WorkFilter, shown: number) {
  const hits = filterWork(all, filter)
  return {
    items: hits.slice(0, shown),
    more: hits.length > shown,
    vocabulary: tagVocabulary(all),
    statuses: mergeStatuses([], all),
  }
}
