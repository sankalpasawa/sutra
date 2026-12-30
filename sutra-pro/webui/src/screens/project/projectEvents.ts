import type { AuditRow, NodeMessage, ProjectRow } from '../../api/project'
import type { IconName } from '../../components/ui/Icon'
import { event } from '../team/run/events'
import type { RunEvent } from '../team/run/events'
import { ACTION_WORDS, MOMENTS, clean, reasonWords, textOf, toolWords, verdictPrefix, word } from './projectText'

const seconds = (iso: string | undefined): number | null => {
  const t = Date.parse(iso ?? '')
  return Number.isNaN(t) ? null : t / 1000
}
const SIGNS: ReadonlyArray<[RegExp, IconName]> = [[/^plan\./, 'users'], [/stopped|^kill|cancelled/, 'stop'], [/paused/, 'pause'], [/resumed|created/, 'play'], [/asked/, 'msg'], [/^(verdict|review|scope)\./, 'shield'], [/^tool\./, 'work'], [/failed|error|expired|refused|denied|^trigger\./, 'alert'], [/done|accepted|ended|decided|cleared/, 'check']]
const signOf = (action: string): IconName => SIGNS.find(([re]) => re.test(action))?.[1] ?? 'pulse'
/** The words of the record say "A step": here the step has its name. */
const named = (text: string, name: string | undefined): string => (name ? text.replace(/^A step['’]s /, `${name}’s `).replace(/^A step /, `${name} `).replace(/ this step /, ` ${name} `) : text)
/** A tool of no known kind says nothing that you could use. */
const nothing = (r: AuditRow): boolean => r.action === 'tool.used' && /^other,/.test(clean(r.reason))

/** What the project itself wrote down, beside what its teams did: every row of its record and every hand-off from one step to the next. Only the moments
 *  that changed the project are told outside of All activity. */
export function projectEvents(project: ProjectRow, audit: readonly AuditRow[], messages: readonly NodeMessage[], names: ReadonlyMap<string, string>): RunEvent[] {
  const rows = audit.flatMap((r): RunEvent[] => {
    const at = seconds(r.at)
    if (at === null || nothing(r)) return []
    const said = r.action === 'tool.used' ? toolWords(r.reason) : word(ACTION_WORDS, r.action, 'Something happened')
    const mine = r.actor === 'owner' || clean(r.reason).startsWith('decided_by owner')
    return [event(`p${r.seq}`, at, '', `${named(said, names.get(r.node_id ?? ''))}.`, { note: reasonWords(r, project), inside: !MOMENTS.includes(r.action), sign: mine ? 'user' : signOf(r.action) })]
  })
  const handed = messages.flatMap((m): RunEvent[] => {
    const at = seconds(m.at), text = verdictPrefix(m.body) + textOf(m.body)
    if (at === null) return []
    const who = names.get(m.from?.node_id ?? '') ?? 'A step'
    return [event(`h${m.seq}`, at, '', `${who} ${text.length > 240 ? `${text.slice(0, 240).trimEnd()}…` : text || 'handed in its work.'}`, { inside: true, sign: 'share' })]
  })
  return [...rows, ...handed]
}

export const newestFirst = (events: readonly RunEvent[]): RunEvent[] => [...events].sort((a, b) => b.at - a.at)
