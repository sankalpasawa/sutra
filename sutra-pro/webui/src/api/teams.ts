/** Teams: the owner's named projects (D426) — rename and delete (hide) a project without a model call, and the
 *  project last picked on Attention.
 *
 *  The contract (sutra_app/orchestrator/api/teams.py, model sutra_app/orchestrator/models.py:635 DepartmentOut):
 *    PATCH  /api/teams/{dept_id}  {name}   -> DepartmentOut        the token; names the bad field in details.field (teams.py:71-74)
 *    DELETE /api/teams/{dept_id}           -> {"hidden": true}     the token; its runs and files stay on disk (teams.py:76-79)
 *    GET    /api/teams/last                -> {dept}               read, no token; "" = Let Sutra choose (teams.py:61-63)
 *    PUT    /api/teams/last       {dept}   -> {dept}               the token (teams.py:65-67)
 *  `dept_id` matches DEPT_ID_RE `^[a-z][a-z0-9-]{1,39}$` (engine/spec.py:36); the route answers 422 for any other shape,
 *  before the handler runs. Every route but the read carries the X-Sutra-Token (api.patch/del/put attach it).
 *
 *  The mappers keep what the server sent and invent nothing. */
import { ApiError, api } from './client'

/* ---------------- the wire ---------------- */

/** DepartmentOut (models.py:635-644): the team as the server keeps it. Only the fields the sidebar reads are typed; the
 *  rest are carried through untouched where needed. */
export interface DepartmentOut {
  id: string
  name: string
  purpose?: string
  node_status?: string
  live_task_id?: string | null
  last_status?: string | null
  session_id?: string | null
}

/** What the rename/delete flow needs about a team. */
export interface Team {
  id: string
  name: string
  purpose: string
  /** The team's node status (DepartmentOut.node_status), '' when the server sent none. */
  status: string
}

/* ---------------- the server's rules, mirrored ---------------- */

/** engine/spec.py:36 — the department-id rule, no underscore; the route rejects any other shape (teams.py:71,76). */
export const DEPT_ID_RE = /^[a-z][a-z0-9-]{1,39}$/
/** TeamAdmin's rule, the sentence the owner reads: a project name is 1 to 80 characters (teams.py:30). */
export const TEAM_NAME_CHARS = 80

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

function line(v: unknown): string {
  const s = typeof v === 'string' ? v : ''
  return s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** A name as the owner typed it, trimmed; control characters collapsed. '' for a non-string. */
export function cleanTeamName(value: unknown): string {
  return line(value)
}

/** Why a cleaned name would be refused here, in words, or '' — the cheap client check before the PATCH (the server has
 *  the final say and its sentence is shown if it refuses). Counted in code points, like Python's len(). */
export function teamNameProblem(name: string): string {
  if (name === '') return 'A project needs a name.'
  if ([...name].length > TEAM_NAME_CHARS) return `A project name can be at most ${TEAM_NAME_CHARS} characters.`
  return ''
}

/* ---------------- mappers ---------------- */

export function mapTeam(raw: unknown): Team {
  const r = isObj(raw) ? raw : {}
  return {
    id: line(r.id),
    name: line(r.name) || line(r.id) || 'Untitled project',
    purpose: line(r.purpose),
    status: typeof r.node_status === 'string' ? r.node_status : '',
  }
}

/* ---------------- plain words for a failure ---------------- */

const UNREACHABLE = 'Sutra Pro could not be reached. Check that it is still open.'

/** Why a rename failed. The server's envelope carries its own sentence (ApiError.message), so a refusal shows it; the
 *  status gives the fallback when it did not. */
export function renameErrorWords(err: unknown): string {
  if (!(err instanceof ApiError)) return UNREACHABLE
  if (err.status === 422) return err.message || 'That name was not accepted. Use 1 to 80 plain characters.'
  if (err.status === 404) return 'Sutra Pro could not find that project any more.'
  if (err.status === 401) return 'Sutra Pro did not accept the change from this window. Reload it and try again.'
  if (err.status === 409) return err.message || 'That project is busy. Stop it first.'
  return err.message || 'The project could not be renamed. Try again.'
}

/** Why a delete (hide) failed. A working project is refused by the server (409); its words are shown. */
export function deleteErrorWords(err: unknown): string {
  if (!(err instanceof ApiError)) return UNREACHABLE
  if (err.status === 404) return 'That project is already gone.'
  if (err.status === 409) return err.message || 'That project is working. Stop it first, then delete it.'
  if (err.status === 401) return 'Sutra Pro did not accept the change from this window. Reload it and try again.'
  return err.message || 'The project could not be deleted. Try again.'
}

/** The question the owner answers before a delete, as the old rail asks it (project_rail.js:374). */
export const deleteQuestion = (name: string): string =>
  `Delete ${cleanTeamName(name) || 'this project'}? It leaves the sidebar. Its runs and files stay on disk.`

/* ---------------- reads and writes ---------------- */

/** Rename a project (PATCH: the token rides on the header). Resolves to the team as the server kept it. */
export async function renameTeam(deptId: string, name: string): Promise<Team> {
  return mapTeam(await api.patch<unknown>(`/api/teams/${encodeURIComponent(deptId)}`, { name }))
}

/** Delete (hide) a project (DELETE: the token). Resolves true when the server reports it hidden; its runs and files stay. */
export async function hideTeam(deptId: string): Promise<boolean> {
  const res = await api.del<unknown>(`/api/teams/${encodeURIComponent(deptId)}`)
  return isObj(res) && res.hidden === true
}

/** The project last picked on Attention ("" = Let Sutra choose). Read: no token. */
export async function fetchLastPick(): Promise<string> {
  const res = await api.get<unknown>('/api/teams/last')
  return isObj(res) && typeof res.dept === 'string' ? res.dept : ''
}

/** Keep the project picked on Attention (PUT: the token). Resolves to the dept the server kept. */
export async function saveLastPick(dept: string): Promise<string> {
  const res = await api.put<unknown>('/api/teams/last', { dept })
  return isObj(res) && typeof res.dept === 'string' ? res.dept : ''
}
