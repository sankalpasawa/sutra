/** Chat wire fixtures: a stored message and its cards built from the REAL wire keys of orchestrator/models.py
 *  (ChatMessageOut :495-520 and the card models :258-490, :806), so a test cannot pass on an invented shape. */
import type { ChatBlock, ChatMessageFull, ChatSessionOut } from '../../api/chat'

export const wire = (over: Partial<ChatMessageFull> = {}): ChatMessageFull => ({
  id: 1,
  session_id: 'cs_org',
  role: 'agent',
  who: 'sutra',
  kind: 'text',
  text: '',
  state: 'ok',
  at: '2026-12-05T10:00:00Z',
  blocks: [],
  ordered: false,
  ...over,
})

export const userWire = (over: Partial<ChatMessageFull> = {}): ChatMessageFull => wire({ role: 'user', who: 'user', ...over })

export const block = (type: ChatBlock['type'], text = '', over: Partial<ChatBlock> = {}): ChatBlock => ({
  type,
  kind: type === 'text' || type === 'thinking' ? 'other' : 'read',
  name: type === 'tool_use' ? 'read_file' : '',
  text,
  ...over,
})

/** The ChatCard union members, each as the server sends it. */
export const cards = {
  task: { type: 'task', task_id: 'tsk_1', dept_id: 'web-design', dept_name: 'Web Design', title: 'Build the landing page', status: 'running' },
  done: { type: 'done', task_id: 'tsk_1', dept_name: 'Web Design', title: 'Build the landing page', status: 'done', outcome: 'The page is live.', report: { dept_id: 'web-design', run_id: 'run_1', label: 'Project work report' } },
  team_chat: { type: 'team_chat', node_id: 'web-design', name: 'Web Design', kind: 'department', session_id: 'cs_dept_web', about: 'started' },
  needs_you: { type: 'needs_you', dept_id: 'web-design', dept_name: 'Web Design', question_message_id: 4, text: 'Which brand colour should the page use?', options: ['Rust', 'Slate', 'Moss'] },
  approval: { type: 'approval', change_id: 'chg_1', question: 'Add a Support team?', options: [{ id: 'yes', label: 'Yes, add it' }, { id: 'no', label: 'Not now' }], impact: ['One new team'], adds: [{ ref: 'r1', name: 'Support site' }] },
  choice: { type: 'choice', question: 'Which stack?', options: [{ id: 'a', label: 'Static site' }, { id: 'b', label: 'Web app' }] },
  node_approval: { type: 'node_approval', project_id: 'prj_aaaaaaaaaaaa', approval_id: 'apr_1', kind: 'tier', tier: 4, question: 'Allow the app tools for this step?', options: ['allow_once', 'refuse'], expires_at: '2026-12-06T00:00:00Z' },
  system_permission: { type: 'system_permission', project_id: 'prj_aaaaaaaaaaaa', approval_id: 'apr_2', item: 'screen_recording', label: 'Screen recording', level: 'read', steps: ['Open System Settings', 'Allow Sutra Pro'], options: ['check_again', 'skip'] },
  chart_change: { type: 'chart_change', change_id: 'chg_2', decision: 'add', summary: 'Add a Support team under Operations', added: [{ id: 'support', name: 'Support', kind: 'department' }], moved: [], archived: [], pending: true },
  deliverable: { type: 'deliverable', task_id: 'tsk_1', run_id: 'run_1', dept_id: 'web-design', label: 'Project work report', text: '## Report\n\nAll **done**.', cut: false, changes: { files: [{ path: 'index.html', status: 'new' }], more: 0 } },
  answer_sources: { type: 'answer_sources', question: 'Where is the config?', sources: [], checked: 3, missing: 1, more: 0 },
  atom: { type: 'atom', atom_id: 'atm_1', outcome: 'closed', label: 'Check links', goal: 'Every link opens', rows: [{ label: 'Result', text: 'All 12 open' }] },
} as const

export const cardMsg = (id: number, card: unknown, over: Partial<ChatMessageFull> = {}): ChatMessageFull => wire({ id, kind: 'card', text: '', card, ...over })

export const sessionWire = (over: Partial<ChatSessionOut> = {}): ChatSessionOut => ({
  id: 'cs_org',
  node_id: 'root',
  kind: 'org',
  title: 'Sutra',
  writable: true,
  status: 'active',
  last_message_id: 0,
  ...over,
})
