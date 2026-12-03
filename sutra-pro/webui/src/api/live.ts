import { api } from './client'
import type { GraphData, Project, ProjectStatus, VaultNote, VaultTreeDept } from './types'

/** `ProjectOut` from GET /api/projects (sutra_app/orchestrator/models.py). */
interface ProjectOut {
  id: string
  title?: string
  status: string
  paused?: boolean
  budget_usd?: number | null
  created_at?: string
}

/** The backend's 8 project statuses → the sidebar's 3 status dots. */
export function mapStatus(status: string, paused: boolean): ProjectStatus {
  if (paused || status === 'awaiting_approval') return 'attention'
  if (status === 'running' || status === 'planning' || status === 'reviewing') return 'running'
  return 'idle' // done, done_with_open_items, stopped, failed
}

/** GET /api/projects (read → no token needed). Newest first, per the backend. */
export async function fetchProjects(): Promise<Project[]> {
  const rows = await api.get<ProjectOut[]>('/api/projects')
  return rows.map((r) => ({
    id: r.id,
    name: r.title?.trim() || 'Untitled project',
    status: mapStatus(r.status, Boolean(r.paused)),
  }))
}

/** POST /api/projects (write → api.post attaches X-Sutra-Token). Returns the
 *  org-chat message id for the started project. */
export async function createProject(text: string): Promise<{ message_id?: string; duplicate?: boolean }> {
  const raw = crypto.randomUUID ? crypto.randomUUID() : `web-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
  const client_id = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
  return api.post('/api/projects', { client_id, text })
}

// TODO(chunk-4 / sutra-vault-be): /api/vault/* is not merged yet, so these 404
// today and the data source falls back to mock. When the sutra-vault-be endpoints
// land (tree / doc / graph), these light up with no UI change — just flip LIVE.
export const fetchVaultTree = (): Promise<VaultTreeDept[]> => api.get('/api/vault/tree')
export const fetchVaultNote = (id: string): Promise<VaultNote> =>
  api.get(`/api/vault/doc?path=${encodeURIComponent(id)}`)
export const fetchVaultGlobalGraph = (): Promise<GraphData> => api.get('/api/vault/graph?scope=global')
