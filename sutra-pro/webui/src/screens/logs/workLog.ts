import type { AtomLogEntry, AtomLogStatus, Counts } from '../../api/atomLog'
import { localDay } from '../../api/atomLog'
import type { State } from '../../components/ui/Mark'
import { isJob, JOB } from '../../lib/faces'
import { clock, date, day } from '../../lib/when'

/** How a step ended: the mark, the word in the table, and what the word means. */
export const RESULT: Record<AtomLogStatus, { mark: State; word: string; means: string }> = {
  closed: { mark: 'done', word: 'passed', means: 'its check ran and passed' },
  verify_failed: { mark: 'bad', word: 'did not pass', means: 'its check found a fault, also at the last try' },
  abandoned: { mark: 'off', word: 'left out', means: 'it ended before a check passed, and the reason says why' },
  refused: { mark: 'stop', word: 'refused', means: 'it broke a rule before any work was done' },
}
export const RESULTS = Object.keys(RESULT) as AtomLogStatus[]
export const resultOf = (status: string): { mark: State; word: string; means: string } => RESULT[status as AtomLogStatus] ?? { mark: 'off', word: status.replace(/_/g, ' ') || 'not known', means: '' }

/** The steps that the agents and the app take themselves carry one sentence of the rule they follow (library/specs/function_specs.json); this is what each is about. */
const PLAIN: Readonly<Record<string, string>> = {
  'The brief becomes a charter that passes the stamp, or the owner is asked what is missing': 'Is it clear what you want?',
  "The owner's answer is read and passed on": 'Your answer is read and passed on',
  "The owner's answer to the first question is recorded": 'Your answer is written down',
  "The owner's answer to the question is recorded": 'Your answer is written down',
  'Workflows are proposed whose work atoms follow the atom rules': 'What has to be made, and in which parts?',
  'The proposal is priced GRANT, COUNTER or REFUSE with a limit, within the budget left': 'Is there enough budget?',
  'The run envelope of the workflow is checked, it runs only within its limits': 'Is it allowed to run?',
  'Registered workflows get an order and named holds': 'What comes first, and what waits?',
  'Every done-when item has a finding with evidence': 'Is each thing you asked for proved?',
  'The goal is declared reached only if code finds the site workable': 'Is everything there that you asked for?',
}
/** What was to be done, for a reader: the plain words of a step that the app takes itself, else the words it was given. */
export const stepWords = (goal: string): string => PLAIN[goal] ?? (/^The \S+ answers the hand-off \S+ with a reply that follows its rules$/.test(goal) ? 'One agent answers another' : goal)

/** What the number of a step says: `<run>:W-3.2.a1` is a step of workflow W3.2 in that run. Another shape is of no workflow. */
export function placeOf(atomId: string): { run: string | null; workflow: string | null } {
  const m = /^(?:(j2-[A-Za-z0-9_-]{1,120}):)?(?:W-(\d+(?:\.\d+)*)\.a\d+)?/.exec(atomId)
  return { run: m?.[1] ?? null, workflow: m?.[2] ? `W${m[2]}` : null }
}
/** Who did it: a step of a workflow is a builder's, any other one is of the agent it hangs on. */
export function byOf(nodeId: string, workflow: string | null): string {
  const last = nodeId.split('.').pop() ?? ''
  return workflow ? 'a builder' : isJob(last) ? JOB[last] : 'the team'
}
/** What a step was for: its workflow, or the project when an agent did it. `whole` has both. */
export function forOf(r: AtomLogEntry, project: string): { tag: string | undefined; name: string; whole: string } {
  const { workflow } = placeOf(r.atomId)
  const name = workflow ? r.workflow : project
  return { tag: workflow ?? undefined, name, whole: [[workflow, r.workflow].filter(Boolean).join(' '), project].filter(Boolean).join(', ') }
}
/** "7 of 8": how many checks passed. One that did not run is not among the passed ones, and the hint says so. */
export function checksOf(c: Counts | null): { text: string; bad: boolean; hint?: string } | null {
  if (c === null) return null
  const idle = c.all - c.run
  return { text: `${c.passed} of ${c.all}`, bad: c.passed < c.run, hint: idle > 0 ? `${idle} did not run` : undefined }
}
/** "the last day counts" of "named-test: the last day counts"; a check without words of its own is its kind. */
export const checkSays = (method: string): string => method.replace(/^[a-z][a-z_-]*:\s*(?=\S)/i, '')
/** "named-test" is "named test". */
export const checkWords = (check: string | null): string => (check ? check.replace(/[-_]/g, ' ') : '')

export type When = 'all' | 'today' | 'week' | 'month' | 'between'
export interface LogPick {
  project: string
  result: string
  when: When
  from: string
  to: string
  find: string
}
export const EVERYTHING: LogPick = { project: '', result: '', when: 'all', from: '', to: '', find: '' }
export const isPicked = (p: LogPick): boolean => p.project !== '' || p.result !== '' || p.when !== 'all' || p.find.trim() !== ''

/** Pure: the first and the last day of a pick, both included; '' is open. */
export function daysOf(p: LogPick, now: Date = new Date()): { from: string; to: string } {
  if (p.when === 'between') return { from: p.from, to: p.to }
  if (p.when === 'all') return { from: '', to: '' }
  const first = p.when === 'month' ? new Date(now.getFullYear(), now.getMonth(), 1) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - (p.when === 'week' ? 6 : 0))
  return { from: localDay(first.getTime()), to: '' }
}

/** Pure: the steps that fit the pick, the newest first. A step without a time fits no day. */
export function pickRows(rows: ReadonlyArray<AtomLogEntry>, p: LogPick, now: Date = new Date()): AtomLogEntry[] {
  const { from, to } = daysOf(p, now)
  const words = p.find.trim().toLowerCase()
  return rows
    .filter((r) => {
      if (p.project && r.departmentId !== p.project) return false
      if (p.result && r.status !== p.result) return false
      if (from || to) {
        if (r.at === null) return false
        const d = localDay(r.at)
        if ((from && d < from) || (to && d > to)) return false
      }
      if (!words) return true
      const { workflow } = placeOf(r.atomId)
      return [String(r.seq), r.goal, stepWords(r.goal), workflow, r.workflow, r.atomId, r.nodeId, checkWords(r.check), r.reason].some((t) => t?.toLowerCase().includes(words))
    })
    .sort((a, b) => b.seq - a.seq)
}

/** Pure: the line under the sentence of the page. It counts only what is read, and says so when older steps are not. */
export function logWords(rows: ReadonlyArray<AtomLogEntry>, total: number | null, more: boolean): string {
  if (rows.length === 0) return 'A step is one small piece of work with a check of its own.'
  const n = (x: number): string => x.toLocaleString('en-US')
  const bad = rows.filter((r) => r.status === 'verify_failed').length
  const again = rows.filter((r) => r.status === 'closed' && (r.attempt ?? 0) > 1).length
  const first = rows.reduce<number | null>((low, r) => (r.at !== null && (low === null || r.at < low) ? r.at : low), null)
  const steps = `${n(total ?? rows.length)} ${(total ?? rows.length) === 1 ? 'step' : 'steps'}`
  const since = first === null ? '' : ` since ${day(first / 1000)}`
  return `${steps}${more ? '' : since}. ${more ? `Of the newest ${n(rows.length)}, ` : ''}${n(bad)} did not pass, and ${n(again)} passed only at a later try.`
}

/** The time of a step in one short line: "15:34" today, "28 Dec 15:34" before. */
export function timeOf(r: AtomLogEntry, now: Date = new Date()): string {
  if (r.at === null) return ''
  const at = r.at / 1000
  return localDay(r.at) === localDay(now.getTime()) ? clock(at) : `${date(at, now)} ${clock(at)}`
}

const cell = (v: string | number | null): string => {
  const text = v === null ? '' : String(v)
  // a cell that begins like a formula is kept as text by a spreadsheet
  const safe = /^[=+\-@\t]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
/** Pure: the steps as a table file (CSV) with the words of the page. */
export function csvOf(rows: ReadonlyArray<AtomLogEntry>, projectName: (id: string | null) => string): string {
  const head = ['No.', 'When', 'Result', 'What was to be done', 'Project', 'Workflow', 'By', 'Check', 'Checks passed', 'Try', 'Reason']
  const lines = rows.map((r) => {
    const { workflow } = placeOf(r.atomId)
    return [r.seq, r.ts, resultOf(r.status).word, stepWords(r.goal), projectName(r.departmentId), [workflow, r.workflow].filter(Boolean).join(' '), byOf(r.nodeId, workflow), checkWords(r.check), checksOf(r.checks)?.text ?? '', r.attempt, r.reason].map(cell).join(',')
  })
  return [head.join(','), ...lines].join('\r\n')
}
