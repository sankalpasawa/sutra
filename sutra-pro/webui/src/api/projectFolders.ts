import { api } from './client'
import type { Access } from './settings'

/** One project that works in a folder of its own: GET /api/teams/folders (sutra_app/orchestrator/api/teams.py), a read. */
export interface ProjectFolder {
  id: string
  name: string
  path: string
  access: Access
  usable: boolean
}
interface LiveFolder {
  team_id?: unknown
  name?: unknown
  path?: unknown
  access?: unknown
  usable?: unknown
}

export function mapFolders(raw: unknown): ProjectFolder[] {
  const text = (v: unknown): string => (typeof v === 'string' ? v : '')
  return (Array.isArray(raw) ? (raw as LiveFolder[]) : [])
    .filter((r) => r && typeof r === 'object' && text(r.team_id) !== '' && text(r.path) !== '')
    .map((r) => ({ id: text(r.team_id), name: text(r.name) || text(r.team_id), path: text(r.path), access: r.access === 'read' ? 'read' : 'edit', usable: r.usable !== false }))
}

export const fetchProjectFolders = async (): Promise<ProjectFolder[]> => mapFolders(await api.get<unknown>('/api/teams/folders'))
