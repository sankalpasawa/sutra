/** Settings, Working folder: GET/PUT/DELETE /api/connectors/workdir, sutra_app/connectors/api.py. */
import { api } from './client'
import { clean, isObj, num } from './settings'

const WORKDIR_PATH = '/api/connectors/workdir'

export type Access = 'read' | 'edit'
export interface WorkdirEntry {
  name: string
  dir: boolean
}
export interface WorkdirPreview {
  entries: WorkdirEntry[]
  total: number
  capped: boolean
  readable: boolean
}
export interface Workdir {
  /** '' when no folder is set. */
  path: string
  usable: boolean
  problem: string
  access: Access
  preview: WorkdirPreview | null
  /** CLAUDE.md, .claude/CLAUDE.md or AGENTS.md when the folder has one the team follows; '' otherwise. */
  instructions: string
}

/** `workdir_body` (connectors/api.py:182): {path, usable, problem, access, preview, instructions}. */
export interface LiveWorkdir {
  path?: string | null
  usable?: boolean
  problem?: string | null
  access?: string | null
  preview?: { entries?: Array<{ name?: string; kind?: string }>; total?: number; shown?: number; capped?: boolean; readable?: boolean } | null
  instructions?: { file?: string; chars?: number } | null
}

export function mapWorkdir(raw: LiveWorkdir): Workdir {
  const p = isObj(raw.preview) ? raw.preview : null
  const entries = p && Array.isArray(p.entries) ? p.entries.filter(isObj).map((e) => ({ name: clean(e.name), dir: e.kind === 'dir' })) : []
  return {
    path: clean(raw.path),
    usable: raw.usable === true,
    problem: clean(raw.problem),
    access: raw.access === 'read' ? 'read' : 'edit',
    preview: p
      ? { entries: entries.filter((e) => e.name), total: num(p.total) ?? entries.length, capped: p.capped === true, readable: p.readable !== false }
      : null,
    instructions: isObj(raw.instructions) ? clean(raw.instructions.file) : '',
  }
}

export const fetchWorkdir = async (): Promise<Workdir> => mapWorkdir(await api.get<LiveWorkdir>(WORKDIR_PATH))

/** PUT {path[, access]}: the folder is checked first; a refusal writes nothing. Without `access` a new folder may be read and changed. */
export async function saveWorkdir(path: string, access?: Access): Promise<Workdir> {
  const chosen = path.trim()
  return mapWorkdir(await api.put<LiveWorkdir>(WORKDIR_PATH, access ? { path: chosen, access } : { path: chosen }))
}

/** PUT {access} with no path: only what a team may do in the folder already chosen changes. */
export const saveWorkdirAccess = async (access: Access): Promise<Workdir> =>
  mapWorkdir(await api.put<LiveWorkdir>(WORKDIR_PATH, { access }))

export const clearWorkdir = async (): Promise<Workdir> => mapWorkdir(await api.del<LiveWorkdir>(WORKDIR_PATH))

/** The folder rules of check_folder (connectors/workdir.py): the refusal names them, since the client drops the reason. */
export const WORKDIR_REFUSED: Partial<Record<number, string>> = {
  422: 'That folder could not be used. Write the full path of a folder that exists and that you can read; the top of the disk and Sutra Pro’s own data folder are refused.',
}
