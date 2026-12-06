import { api } from './client'

/** GET /api/teams/last -> {dept} (sutra_app/orchestrator/api/teams.py): the project last picked on the Start heading, '' for none.
 *  The write side is `saveLastProject` (PUT, api/output.ts). The old Home read it back on open (home.js loadPick); Start now does too. */
export async function fetchLastProject(): Promise<string> {
  const got = await api.get<{ dept?: unknown }>('/api/teams/last')
  return got && typeof got.dept === 'string' ? got.dept.trim() : ''
}
