/* The owner's words for the project page — ported from project_view.js (MAN-13, D326).
 * Pure: strings in, strings out, no DOM. Every label is the owner's: no "node", "lease" or
 * "tier" leaks through. React components render these (escaping is React's job, so these
 * never HTML-escape). */
import { ownBudget } from '../api/project'
import type { AuditRow, DecidedRow, ProjectRow } from '../api/project'
import { capital, sentence, several } from './words'

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

export const clean = (v: unknown): string =>
  (typeof v === 'string' ? v : Number.isFinite(v) ? String(v) : '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** For words that stand after a colon. */
export const small = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1)

const word = <T>(table: Record<string, T>, key: string, fallback: T): T =>
  Object.prototype.hasOwnProperty.call(table, key) ? table[key] : fallback
export { word }

const STATUS_WORDS: Record<string, string> = {
  planning: 'Planning',
  awaiting_approval: 'Waiting for your answer',
  running: 'Working',
  reviewing: 'Being checked',
  done: 'Done',
  done_with_open_items: 'Done, with something left open',
  stopped: 'Stopped',
  failed: 'Could not finish',
}

export const ACTIVE = ['leased', 'running', 'handing_off']
export const FINAL = ['done', 'done_with_open_items', 'stopped', 'failed']

/** Why a team of a project cannot be written to, or nothing when it can. Words to a team that is not at work begin new work of that team alone: inside a
 *  plan that still goes on, no other team would wait for it and the project would not count it. */
export function whyNoWords(status: string, atWork: boolean, archived: boolean, name: string): string {
  if (archived) return 'This project is archived. It can be read, not written to.'
  if (atWork || status === 'done' || status === 'done_with_open_items') return ''
  if (FINAL.includes(status)) return `${name} is not at work. Go on with the project, and you can write to it again.`
  return `${name} is not at work now. You can ask it for a change when the whole project is finished.`
}

/** The owner's word for each decision token. */
export const ANSWERS: Record<string, string> = {
  allow_once: 'Yes, this once',
  allow_project: 'Yes, always in this project',
  deny: 'No',
  check_again: 'Check again',
  skip: 'Go on without it',
}
/** Two questions are not about a permission: the reviewer's "send the steps back?" (D393), and whether work outside its place is kept. */
export const ANSWERS_OF: Record<string, Record<string, string>> = {
  review: { allow_once: 'Send them back', deny: 'Leave as it is' },
  scope_violation: { allow_once: 'Keep it', deny: 'Set it aside' },
}

export const POLICY_WORDS: Record<string, string> = {
  stop_branch: 'A team that fails stops only the teams after it',
  stop_all: 'A team that fails stops the whole project',
}

export const ACTION_WORDS: Record<string, string> = {
  'project.created': 'Project started',
  'project.stopped': 'Project stopped',
  'project.paused': 'Project paused',
  'project.resumed': 'Project continued',
  'project.continued': 'You let the project go on',
  'project.ended': 'Project ended',
  'project.slept': 'Your computer was asleep or closed',
  'plan.accepted': 'Plan accepted',
  'plan.refused': 'Plan refused',
  'plan.defaults': 'Plan used its usual settings',
  'grant.issued': 'A team was given what it may do',
  'grant.denied': 'A team was refused something',
  'gate.asked': 'Asked you for a permission',
  'gate.decided': 'A question was answered',
  'gate.refused': 'A question was not answered in time',
  'approval.denied': 'You said no',
  'system.asked': 'Asked about your computer',
  'system.cleared': 'Your computer allowed it',
  'system.skipped': 'Skipped something your computer must allow',
  'system.late_denied': 'Your computer did not allow it',
  'system.still_needed': 'Your computer still does not allow it',
  'system.elevated': 'Sutra was opened as administrator',
  'node.spawned': 'A team started',
  'node.leased': 'A team is about to start',
  'node.restarted': 'A team started again',
  'node.continued': 'A team goes on from where it stopped',
  'node.retry': 'A team was tried again',
  'node.expired': 'A team went quiet and was stopped',
  'node.error': 'A team had a problem',
  'node.cancelled': 'A team was cancelled',
  'node.rework': 'A team was sent back',
  'node.heartbeat_lost': 'A team went quiet',
  'node.lease_extended': 'A team was given more time',
  'node.done': 'A team finished',
  'node.failed': 'A team did not finish',
  'handoff.accepted': 'A team handed in its work',
  'handoff.refused': "A team's work was not accepted",
  'scope.violation': 'A team changed files that were not its own',
  'scope.quarantined': "A team's work was set aside",
  'scope.unchecked': 'Sutra could not check which files this team changed',
  'review.started': 'The reviewer started',
  'review.loop_cap': 'The reviewer was not asked again',
  'verdict.received': 'The reviewer gave its opinion',
  'verdict.refused': "The reviewer's opinion could not be used",
  'tool.used': 'A team used a tool',
  'tool.pending': "A team's list of tools is being written",
  'tool.logged': "A team's list of tools was written",
  'trigger.cap_reached': 'A team reached a limit',
  'trigger.lease_lost': 'A team stopped answering',
  'trigger.egress_scrub': "Private words were taken out of a team's messages again and again",
  'trigger.project_wall': 'The project ran too long',
  'trigger.project_usd': 'The project spent more than you set',
  'trigger.project_month': 'Your monthly limit was reached',
  'node.stopped': 'A team was stopped',
  kill: 'The kill switch was used',
  pause: 'Everything was paused',
  resume: 'Everything was continued',
  'plan.empty': 'The plan named no team',
  'plan.malformed': 'The plan could not be read',
  'plan.owner_access': 'The plan needed more than your folder setting allows',
  'plan.too_big': 'The plan was too big',
}

/** The moments that changed the project itself. Everything else in its record is how it was made. */
export const MOMENTS: readonly string[] = [
  'project.created', 'plan.accepted', 'plan.refused', 'gate.asked', 'system.asked', 'gate.decided', 'approval.denied', 'project.paused', 'project.resumed', 'project.continued',
  'project.stopped', 'project.ended', 'project.decide_for_me', 'node.rework', 'verdict.received', 'review.loop_cap', 'trigger.project_usd',
  'trigger.project_month', 'trigger.project_wall', 'scope.violation',
]

const NO_REASON = [
  'tool.pending',
  'tool.logged',
  'grant.issued',
  'project.continued',
  'project.decide_for_me',
  'node.continued',
  'node.spawned',
  'node.leased',
  'node.heartbeat_lost',
  'node.lease_extended',
  'plan.accepted',
  'node.done',
  'kill',
  'pause',
  'resume',
]

const OPINION_WORDS: Record<string, string> = {
  approve: 'approves of the work',
  changes: 'asks for changes',
  reject: 'does not approve of the work',
}

const TOOL_VERBS: Record<string, string> = {
  read: 'read',
  edit: 'changed',
  run: 'ran commands',
  search: 'searched',
  web: 'used the web',
  sutra: "looked at Sutra's own data",
  github: 'read GitHub',
  other: 'used a tool',
}
const GIT_NAMES = ['HEAD', 'index', 'COMMIT_EDITMSG', 'ORIG_HEAD', 'FETCH_HEAD', 'MERGE_HEAD', 'packed-refs']
const OWN_FILES: Record<string, string> = { 'project.md': 'its report', 'report.md': 'its report' }
const has = (table: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(table, key)

/** The run's own plumbing (engine/host/handoff.py ENGINE_FILES): never named as the step's output. */
const PLUMBING = [
  'agent_live.json', 'artifacts.json', 'atoms.json', 'audits.json', 'autofix.json', 'calls.jsonl',
  'changes.json', 'chat.jsonl', 'choices.json', 'conditions.json', 'conflicts.json', 'deliverable.json',
  'events.jsonl', 'goal.json', 'handoff.accepted.json', 'handoff.json', 'inbox.jsonl', 'live.json',
  'map.json', 'needs.json', 'node_context.json', 'output.json', 'outputs.jsonl', 'receipts.jsonl',
  'report.json', 'report.md', 'run.stderr.log', 'run.stdout.log', 'settings.json', 'snapshot.json',
  'status.json', 'summary.json', 'summary.txt', 'task.json', 'timing.json', 'tools.jsonl', 'trace.jsonl',
  'verdict.json', 'workflows.json',
]
const ENGINE_WORDS = /rubric|done-when|necessary condition|workflow|\batoms?\b|\bJ2\b|checks? (?:pass|fail)/i

/** The reasons that the server and the engine write in words of their own, as you read them. */
const REASONS: ReadonlyArray<[RegExp, string]> = [
  [/kill switch|kill file/, 'The kill switch was used'],
  [/^(stopped|reset) by you$/, 'You stopped it'],
  [/^waiting task .* did not finish$|a step it needed/, 'A team before it did not finish'],
  [/^not approved: you said no$/, 'You said no to something it asked for'],
  [/the computer did not allow it/, 'Your computer did not allow something it needs'],
  [/^no step finished$/, 'No team finished'],
  [/^some steps/, 'Some teams left something open'],
  [/went quiet/, 'It went quiet, and was stopped'],
]
/** The server's other reasons are whole sentences for you, and begin like this. What begins in any other way is the text of a program: it stays in the run report. */
const SENTENCE = /^(its results|its verdict|it changed|it had|this step |this project|the project|the question|the request|the review|the app was|the computer|your |sutra was|not approved|following)/

export const SIGNED_OUT = /not signed in|signed out|sign in again/i
/** What broke a run off, when it has a reason that means something to you; '' for all that only the program can read. */
export const brokeOff = (why: string): string => (/\bbudget reached/i.test(why) ? 'its budget was reached' : SIGNED_OUT.test(why) ? 'the account was signed out' : /can't reach the api|ENOTFOUND|ECONNREFUSED/i.test(why) ? 'the internet did not answer' : '')

/** Why a team or a project stopped, in your words, without the full stop; '' when no reason was written down. */
export function stopWords(reason: unknown, project: ProjectRow | null): string {
  const raw = clean(reason).replace(/^stopped:\s*/i, '').replace(/[.\s]+$/, '')
  const low = raw.toLowerCase()
  if (!raw) return ''
  if (low === 'stopped on request') {
    const why = isObj(project) && project.status === 'stopped' ? clean(project.stop_reason) : ''
    return why && !/^stopped on request$/i.test(why.replace(/^stopped:\s*/i, ''))
      ? stopWords(why, null)
      : 'It was stopped before it finished'
  }
  const said = REASONS.find(([re]) => re.test(low))?.[1] ?? (brokeOff(raw) || (SENTENCE.test(low) ? raw.replace(/\bstep(s?)\b/g, 'team$1') : 'Something went wrong'))
  return capital(said)
}

/** What Decide for me answered, said like the question (projects.py `_WORDS`), by the row of the server's table. */
const ANSWERED: Record<string, (team: string, project: ProjectRow) => string> = {
  tiers_0_3: (team) => `Yes, ${team} has the usual permissions for its work.`,
  tier_4_github: (team) => `Yes, ${team} may read GitHub with your login.`,
  scope_wide_or_missing: (team) => `Yes, ${team} may change several places of your folder.`,
  estimate_within_ceiling: (_, project) =>
    `Yes, the plan with ${several(project.teams ?? 0, 'team')} may begin. ${ownBudget(project) !== null ? '' : project.budget_usd != null ? 'It may use what was left of your month.' : 'It has no budget.'}`.trim(),
  scope_violation: (team) => `No, the work of ${team} is set aside. It changed files that no team was given.`,
}
export function answeredWords(d: DecidedRow, team: string | undefined, project: ProjectRow): string {
  return ANSWERED[d.rule]?.(team ?? 'a team', project) ?? sentence(`${d.decision === 'yes' ? 'Yes' : 'No'}. ${capital(d.why)}`)
}

/** What one tool-use row says in plain words (project_view.js `toolWords`). */
export function toolWords(reason: unknown): string {
  const m = /^(read|edit|run|search|web|sutra|github|other)(?: (.+?))?, (\d+) times?$/.exec(clean(reason))
  if (!m) return 'A team used a tool'
  const times = Number(m[3])
  const verb = TOOL_VERBS[m[1]]
  const n = times === 1 ? 'once' : times + ' times'
  if (m[1] === 'read' && GIT_NAMES.indexOf(m[2]) >= 0) return "A team looked at the folder's history, " + n
  const known = m[2] !== undefined && (has(OWN_FILES, m[2]) || PLUMBING.indexOf(m[2]) >= 0)
  if (m[1] === 'read' && known) return 'A team read a project file, ' + n
  if (m[1] === 'edit') return 'A team wrote ' + (known ? 'a project file' : m[2] || 'a file') + ', ' + n
  const what = m[1] === 'read' ? ' ' + m[2] : ''
  return 'A team ' + verb + what + (m[1] === 'run' || m[1] === 'web' ? ' ' : ', ') + n
}

/** The detail line of an audit row (project_view.js `reasonWords`): "" when there is nothing to say. */
export function reasonWords(row: AuditRow, project: ProjectRow | null): string {
  const action = clean(row.action)
  const reason = clean(row.reason)
  if (!reason || NO_REASON.indexOf(action) >= 0) return ''
  if (action === 'tool.used') return ''
  if (action === 'project.stopped' || action === 'node.stopped' || action === 'node.cancelled')
    return stopWords(reason, project)
  if (action === 'project.ended') return reason === 'done' ? '' : word(STATUS_WORDS, reason, '')
  if (action === 'verdict.received') return word(OPINION_WORDS, reason, '')
  if (action === 'gate.decided')
    return reason.startsWith('decided_by owner')
      ? 'you answered'
      : reason
  if (action === 'handoff.accepted') return ''
  return reason
}

const names = (list: string[], n: number): string =>
  list.length <= n ? list.join(', ') : list.slice(0, n).join(', ') + ' and ' + (list.length - n) + ' more'

/** What a hand-off says in plain words: that the step handed its work in, and the files it made. */
function handoffText(body: Record<string, unknown>): string {
  const files = (Array.isArray(body.files) ? body.files : [])
    .map((f) => (isObj(f) ? clean(f.path) : ''))
    .filter((f) => f && PLUMBING.indexOf(f) < 0)
  const changed = (Array.isArray(body.changes) ? body.changes : []).map(clean).filter(Boolean)
  const open = body.status === 'done_with_open_items'
  return (
    'handed in its work' +
    (open ? ', with some things left open' : '') +
    (files.length ? '. It wrote ' + names(files.map((f) => (has(OWN_FILES, f) ? OWN_FILES[f] : f)), 4) : '') +
    '.' +
    (changed.length
      ? ' It changed ' +
        (changed.length === 1 ? '1 file' : changed.length + ' files') +
        ' in your folder: ' +
        names(changed, 3) +
        '.'
      : '')
  )
}

/** What a message body says in the owner's words (project_view.js `textOf`); "" for the engine's own words. */
export function textOf(body: unknown): string {
  if (typeof body === 'string') return ENGINE_WORDS.test(body) ? '' : clean(body)
  if (isObj(body)) {
    if (Array.isArray(body.files) && typeof body.node_id === 'string') return handoffText(body)
    const said = clean(body.summary || body.text || body.message || '')
    return ENGINE_WORDS.test(said) ? '' : said
  }
  return ''
}

/** The verdict prefix of a message, when it carried one (project_view.js messagesHtml). */
export function verdictPrefix(body: unknown): string {
  if (isObj(body) && typeof body.verdict === 'string' && has(OPINION_WORDS, body.verdict))
    return 'gave its opinion: ' + OPINION_WORDS[body.verdict] + '. '
  return ''
}
