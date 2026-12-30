/** A small company as the server answers for it: GET /api/departments, /api/chart/standing, /api/chart, /api/chart/changes, /api/chart/notes. Test-only. */
import type { DepartmentWire } from '../../../api/orgTeams'
import type { RouteTable } from '../../liveHarness'

const dept = (id: string, name: string, over: DepartmentWire = {}): DepartmentWire => ({ id, name, purpose: `What ${name} is for`, node_status: 'idle', live_task_id: null, last_status: null, session_id: `cs_dept_${id}`, functions: [], ...over })
/** Shop is at work, Letters asks, Menu is done, Card and Sign share a project, Data was stopped, New never ran, Old is archived. */
export const DEPARTMENTS = [
  dept('shop', 'Shop', { node_status: 'running', last_status: 'running' }),
  dept('letters', 'Letters', { node_status: 'waiting_on_you' }),
  dept('menu', 'Menu', { node_status: 'filed', last_status: 'done' }),
  dept('card', 'Card', { node_status: 'filed', last_status: 'done' }),
  dept('sign', 'Sign', { last_status: 'queued' }),
  dept('data', 'Data', { last_status: 'stopped' }),
  dept('new', 'New', { purpose: '' }),
  dept('old', 'Old', { last_status: 'done' }),
]
export const SECTIONS = { version: 2, sections: [{ id: 'sec_cafe01', name: 'Cafe', teams: ['shop', 'letters'], collapsed: false, archived: false }, { id: 'sec_none02', name: 'Empty', teams: [], collapsed: false, archived: false }], archived_teams: ['old'] }

const ran = (id: string, runs: number, done: number, total: number, last_at: string | null, project = ''): object => ({ id, runs, first_at: runs ? '2026-05-01T09:00:00Z' : null, last_at, done, total, project_id: project || null, project_title: project ? 'Front of house' : null })
export const STANDING = [
  ran('shop', 3, 2, 8, '2026-05-12T10:00:00Z'), ran('letters', 1, 4, 4, '2026-05-12T09:00:00Z'), ran('menu', 2, 5, 5, '2026-05-10T09:00:00Z'),
  ran('card', 1, 3, 3, '2026-05-11T09:00:00Z', 'prj_1'), ran('sign', 0, 0, 0, null, 'prj_1'), ran('data', 1, 1, 6, '2026-04-02T09:00:00Z'), ran('new', 0, 0, 0, null), ran('old', 1, 1, 1, '2026-03-01T09:00:00Z'),
]
const node = (id: string, kind: string, name: string, parent_id: string | null): object => ({ id, kind, name, parent_id, position: 0 })
export const CHART = { version: 7, nodes: [node('root', 'root', 'Root', null), node('shop', 'department', 'Shop', 'root'), node('till', 'division', 'Till', 'shop'), node('coins', 'division', 'Coins', 'till')] }

const change = (seq: number, over: object): object => ({ seq, id: `chg-${String(seq).padStart(4, '0')}`, at: `2026-05-${String(seq).padStart(2, '0')}T09:00:00Z`, actor: 'user', decision: 'rearrange', status: 'applied', summary: '', reason: '', task_title: '', added: [], moved: [], archived: [], ...over })
/** Newest first, as `newest=true` answers. */
export const CHANGES = [
  change(12, { decision: 'reuse', summary: 'Kept the Shop team' }),
  change(11, { actor: 'chat_agent', status: 'pending_approval', summary: 'Merged Menu into Shop', reason: 'Both write the same card.' }),
  change(10, { actor: 'chat_agent', summary: 'Added the Card team and the Sign team', added: ['card', 'sign'], task_title: 'Open the front' }),
  change(9, { summary: 'Moved Letters under Shop', moved: ['letters'], task_title: 'New project Letters', reason: 'The owner made the project Letters' }),
  change(8, { actor: 'system', status: 'rejected', summary: 'Merge Data into Shop' }),
  ...[7, 6, 5, 4, 3, 2, 1].map((n) => change(n, { summary: `Change ${n}` })),
]
export const NOTES = {
  notes: [
    { kind: 'no_purpose', nodes: [{ id: 'new', label: 'New' }], words: 'New has no purpose.', say: '' },
    { kind: 'quiet', nodes: [{ id: 'data', label: 'Data' }], words: 'Data has had nothing for 40 days.', say: '' },
    { kind: 'overlap', nodes: [{ id: 'menu', label: 'Menu' }, { id: 'card', label: 'Card' }], words: 'Menu looks 80% like Card.', say: 'Join Menu and Card' },
    { kind: 'quiet', nodes: [{ id: 'old', label: 'Old' }], words: 'Old has had nothing for 90 days.', say: '' },
  ],
  total: 4,
}
export const chat = (id: string, last: number): object => ({ id: `cs_dept_${id}`, node_id: id, kind: 'department', title: id, writable: true, status: 'active', last_message_id: last })

/** What the page reads whatever it shows. */
export const companyReads = (over: RouteTable = {}): RouteTable => ({
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
  'GET /api/sections': SECTIONS,
  'GET /api/state?dept=shop&since=1000000000': { status: 'running' },
  'GET /api/chart/standing': STANDING,
  'GET /api/chart': CHART,
  'GET /api/chart/changes?limit=500&newest=true': CHANGES,
  'GET /api/chart/changes/chg-0011/impact': { lines: ['Menu moves into Shop with its 2 runs.'], notes: [] },
  'GET /api/chart/notes': NOTES,
  'GET /api/chats?own=true': [chat('menu', 4), chat('shop', 0)],
  'GET /api/ops/usage?period=month&include_stub=0': { teams: [{ key: 'shop', usd: 3.5 }, { key: 'card', usd: 12 }] },
  ...over,
})
