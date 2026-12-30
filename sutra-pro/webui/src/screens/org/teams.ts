import type { Standing } from '../../api/org'
import { UNCHECKED_WORDS, type TeamRow } from '../../api/orgTeams'
import { isArchivedTeam } from '../../api/sections'
import type { SectionsDoc } from '../../api/sections'
import { teamState } from '../../components/shell/teamState'
import type { State } from '../../components/ui/Mark'
import { day, howLong } from '../../lib/when'

/** One list of teams for the map, the list and the card of the Agent Org: how each one stands, in the same words everywhere, and what it stands with. */

export interface OrgTeam {
  id: string
  name: string
  purpose: string
  state: State
  /** The state in a word or two, for a small circle: "21 of 50". */
  word: string
  /** The same where there is room: "21 of 50 built". */
  says: string
  /** It is done, but its last run left something open. */
  open: boolean
  /** Its chat has a message that you have not read. */
  news: boolean
  /** How much of its newest run is built, 0 to 1. */
  part: number
  /** Its runs; null while the server has not said. */
  standing: Standing | null
  archived: boolean
  sessionId: string | null
}
export interface OrgGroup {
  /** '' for the teams in no section. */
  id: string
  name: string
  teams: OrgTeam[]
  /** A section of yours: its teams stand in the order that you gave them. */
  own?: boolean
}
export const NO_SECTION = 'No section'

const QUIET: Partial<Record<State, string>> = { ask: 'needs you', bad: 'did not finish', stop: 'stopped', wait: 'waiting', next: 'not started', live: 'at work' }

export function orgTeam(t: TeamRow, standing: Standing | null, archived: boolean, news: boolean): OrgTeam {
  const state = teamState(t), total = standing?.total ?? 0, done = standing?.done ?? 0
  const built = state === 'live' && total > 0 ? `${done} of ${total}` : ''
  const unchecked = state === 'done' && t.word === UNCHECKED_WORDS, open = state === 'done' && Boolean(t.open)
  const word = built || (t.queued ? 'waits' : state === 'done' ? (unchecked ? 'not all passed' : open ? 'left open' : 'ready') : (QUIET[state] ?? ''))
  const says = built ? `${built} built` : t.queued ? 'waits for its turn' : unchecked ? 'ready, not all checks passed' : open ? 'something left open' : word
  return { id: t.id, name: t.name, purpose: t.purpose, state, word, says, open, news, part: total > 0 ? done / total : 0, standing, archived, sessionId: t.sessionId }
}

/** The teams as they stand together: your sections in their order, then the teams that share a project, then the rest. Archived teams are not among them. */
export function orgGroups(teams: readonly OrgTeam[], doc: SectionsDoc): OrgGroup[] {
  const left = new Map(teams.filter((t) => !t.archived).map((t) => [t.id, t])), out: OrgGroup[] = []
  const take = (id: string): OrgTeam[] => {
    const t = left.get(id)
    left.delete(id)
    return t ? [t] : []
  }
  for (const s of doc.sections) {
    const mine = s.archived ? [] : s.teams.flatMap(take)
    if (mine.length) out.push({ id: s.id, name: s.name, teams: mine, own: true })
  }
  const shared = new Map<string, OrgTeam[]>()
  for (const t of left.values()) if (t.standing?.project) shared.set(t.standing.project.id, [...(shared.get(t.standing.project.id) ?? []), t])
  for (const [id, mine] of shared) if (mine.length > 1) out.push({ id, name: mine[0]!.standing!.project!.name, teams: mine.flatMap((t) => take(t.id)) })
  if (left.size) out.push({ id: '', name: NO_SECTION, teams: [...left.values()] })
  return out
}

/** `unread`: the chats that have a message you have not read. */
export const orgTeams = (list: readonly TeamRow[], standing: ReadonlyMap<string, Standing> | null, doc: SectionsDoc, unread: ReadonlySet<string> = new Set()): OrgTeam[] =>
  list.map((t) => orgTeam(t, standing?.get(t.id) ?? null, isArchivedTeam(doc, t.id), t.sessionId !== null && unread.has(t.sessionId)))

export const isAtWork = (t: OrgTeam): boolean => t.state === 'live' || t.state === 'wait'
export const needsYou = (t: OrgTeam): boolean => t.state === 'ask'
export const isStopped = (t: OrgTeam): boolean => t.state === 'stop' || t.state === 'bad'

/** The teams nobody has given a purpose, said once for all of them, and the newest one, to begin with; null when each has one. */
export function noPurpose(teams: readonly OrgTeam[]): { says: string; first: string } | null {
  const without = teams.filter((t) => !t.archived && !t.purpose), first = without.at(-1)
  return first ? { says: without.length === 1 ? `${first.name} has no purpose yet` : `${without.length} teams have no purpose yet`, first: first.id } : null
}

const SAME = 60
/** When a team last did something: "now", "36 min ago", "today", "yesterday", "9 May"; '' while nobody has said. */
export function lastUsed(t: OrgTeam, now: Date = new Date()): string {
  if (t.state === 'live') return 'now'
  if (!t.standing) return ''
  if (!t.standing.lastAt) return 'not yet'
  const s = (now.getTime() - new Date(t.standing.lastAt).getTime()) / 1000
  if (s < SAME) return 'now'
  if (s < 3600) return `${howLong(s)} ago`
  return day(t.standing.lastAt, now)
}

const some = (n: number, one: string, more: string): string => (n ? `${n} ${n === 1 ? one : more}` : '')
/** The sentence over the page. */
export function headline(teams: readonly OrgTeam[]): string {
  const here = teams.filter((t) => !t.archived), n = here.length
  if (n === 0) return 'You have no team yet.'
  const busy = [some(here.filter(isAtWork).length, 'at work', 'at work'), some(here.filter(needsYou).length, 'waits for you', 'wait for you')].filter(Boolean).join(', ')
  return busy ? `${n} ${n === 1 ? 'team' : 'teams'}: ${busy}.` : `${n} ${n === 1 ? 'team' : 'teams'}, and none is at work.`
}
