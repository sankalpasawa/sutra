/** Find a project or its work across the whole org: the server reads team and division names, their purpose, task
 *  titles and task outcomes, then the messages of the owner's own chats — full text, best match first (the old rail's search box,
 *  sutra_app/ui/static/js/team_find.js).
 *
 *  The contract (sutra_app/orchestrator/api/insight.py:62-72, model sutra_app/orchestrator/team_find.py:38-50):
 *    GET /api/find?q=  -> {teams: FoundOut[], counts, truncated, messages: [{session_id, message_id, role, title, snippet, at, archived}]}   read, no token
 *  A query under two characters finds nothing ('one character is not a search', team_find.py:53-56); the server says
 *  the same, so the box asks only for a real query. `teams` is at most 20 rows (team_find.py:46 LIMIT); `messages` is at
 *  most 8 (insight.py:26 MESSAGE_HITS). Nothing from the wire is trusted: ids that are not ids never become a route. */
import { api } from './client'
import { chatName } from '../lib/faces'
import { isPlanId, isTeamId, routeOfRef } from '../lib/routes'

/* ---------------- the wire ---------------- */

/** FoundOut (team_find.py:38-45): one team or division that matched, with why and a snippet. */
export interface FoundOut {
  team_id: string
  team_name: string
  node_id: string
  kind: 'department' | 'division'
  address: string
  matched_on: string[]
  snippet?: string
}

/* ---------------- what the find box draws ---------------- */

export interface FindTeam {
  /** The team the row belongs to; its page is /team/<teamId> (a plan id would open /project/<id>). */
  teamId: string
  /** The team itself or the part of it that was found: several rows can be of one team. */
  nodeId: string
  /** The team's address, "Bakery site › Menu", else its name (team_find.py:42). */
  label: string
  /** Plain words: "found in its purpose: the snippet". */
  why: string
  /** The React route that opens it, or null when the id is not one. */
  route: string | null
}

export interface FindChat {
  sessionId: string
  /** The message that matched, null when the server names none. */
  messageId: number | null
  /** When it was written ('' when unknown). */
  at: string
  title: string
  snippet: string
  /** An older, archived chat (team_find.js:54). */
  older: boolean
  /** The owner wrote it. */
  mine: boolean
}

export interface FindResult {
  teams: FindTeam[]
  chats: FindChat[]
  /** More teams matched than are shown: add a word to narrow it (team_find.js:63). */
  truncated: boolean
  /** Nothing matched at all. */
  empty: boolean
}

/* ---------------- the server's rules, mirrored ---------------- */

/** team_find.py:52 MIN_CHARS — a query needs one word of at least two characters. */
export const FIND_MIN_CHARS = 2
/** team_find.py:53 MAX_WORDS — only the first five words count. */
export const FIND_MAX_WORDS = 5

/** Where the words were found, for each field the server names. */
const FIELD_WORDS: Readonly<Record<string, string>> = { name: 'its name', purpose: 'its purpose', task: 'its work', outcome: 'what its work came to' }

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

function line(v: unknown): string {
  const s = typeof v === 'string' ? v : ''
  return s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** The words of a query as the server counts them (team_find.py:52-56): lower case, distinct, the first five; [] when
 *  none of them has two characters, so the box does not ask. */
export function findWordsFor(query: string): string[] {
  const words = [...new Set(line(query).toLowerCase().split(' ').filter(Boolean))].slice(0, FIND_MAX_WORDS)
  return words.some((w) => w.length >= FIND_MIN_CHARS) ? words : []
}

/** Whether a query is worth sending (it has a word of two characters). */
export const isFindable = (query: string): boolean => findWordsFor(query).length > 0

/* ---------------- mappers ---------------- */

/** Why one team is among the hits, in the owner's words: where the words were found, then the line that has them. */
export function whyWords(row: FoundOut): string {
  const fields = (Array.isArray(row.matched_on) ? row.matched_on : [])
    .map(line)
    .filter((f) => Object.prototype.hasOwnProperty.call(FIELD_WORDS, f))
    .map((f) => FIELD_WORDS[f])
  const snippet = line(row.snippet)
  const lead = fields.length ? `found in ${fields.join(' and ')}` : ''
  return [lead, snippet].filter(Boolean).join(': ')
}

export function mapFindResult(raw: unknown): FindResult {
  const r = isObj(raw) ? raw : {}
  const teamsRaw = Array.isArray(r.teams) ? r.teams : []
  const messagesRaw = Array.isArray(r.messages) ? r.messages : []
  const teams: FindTeam[] = teamsRaw.filter(isObj).map((row): FindTeam => {
    const teamId = line(row.team_id)
    return {
      teamId,
      nodeId: line(row.node_id) || teamId,
      label: line(row.address) || line(row.team_name) || teamId,
      why: whyWords(row as unknown as FoundOut),
      route: isTeamId(teamId) || isPlanId(teamId) ? routeOfRef({ projectId: teamId, deptId: teamId }) : null,
    }
  })
  const chats: FindChat[] = messagesRaw.filter(isObj).map((row): FindChat => {
    const sessionId = line(row.session_id)
    return {
      sessionId,
      messageId: typeof row.message_id === 'number' && Number.isInteger(row.message_id) && row.message_id > 0 ? row.message_id : null,
      at: line(row.at),
      title: chatName(sessionId, line(row.title) || sessionId),
      snippet: line(row.snippet),
      older: row.archived === true,
      mine: row.role === 'user',
    }
  })
  return { teams, chats, truncated: r.truncated === true, empty: teams.length === 0 && chats.length === 0 }
}

/* ---------------- the read ---------------- */

/** GET /api/find for a query, or an empty result when the query is not findable (so no request is made). The query is
 *  capped at the server's 200 characters (insight.py:62). */
export async function fetchFind(query: string): Promise<FindResult> {
  if (!isFindable(query)) return { teams: [], chats: [], truncated: false, empty: true }
  const q = line(query).slice(0, 200)
  return mapFindResult(await api.get<unknown>(`/api/find?q=${encodeURIComponent(q)}`))
}
