/** The guided install of a model CLI (D636): GET /api/connectors/setup, POST /setup/{provider}/install, GET and DELETE /setup/jobs/{id}.
 *  Nothing here is sample data: every field is read from the server, and a missing one reads as "not known", never as ready. */
import { api } from './client'
import { clean } from './settings'

const BASE = '/api/connectors/setup'

export type SetupProvider = 'claude' | 'codex'
export type StepState = 'pending' | 'running' | 'done' | 'failed' | 'skipped' | 'waiting'
export type JobState = 'running' | 'done' | 'failed' | 'cancelled'

export interface SetupStep {
  id: string
  label: string
  state: StepState
  detail: string
  url: string
  code: string
}
export interface SetupJob {
  id: string
  provider: SetupProvider
  label: string
  state: JobState
  reason: string
  steps: SetupStep[]
  log: string[]
}
export interface SetupProviderInfo {
  name: SetupProvider
  label: string
  installed: boolean
  signedIn: boolean
  path: string
  canInstall: boolean
  how: string
  blocker: string
  job: SetupJob | null
}
export interface SetupStatus {
  ready: boolean
  providers: SetupProviderInfo[]
}

const STEP_STATES: readonly string[] = ['pending', 'running', 'done', 'failed', 'skipped', 'waiting']
const JOB_STATES: readonly string[] = ['running', 'done', 'failed', 'cancelled']
const asProvider = (v: unknown): SetupProvider => (v === 'codex' ? 'codex' : 'claude')

export function mapJob(raw: Record<string, unknown>): SetupJob {
  const steps = Array.isArray(raw.steps) ? (raw.steps as Record<string, unknown>[]) : []
  return {
    id: clean(raw.id),
    provider: asProvider(raw.provider),
    label: clean(raw.label),
    state: JOB_STATES.includes(clean(raw.state)) ? (clean(raw.state) as JobState) : 'failed',
    reason: clean(raw.reason),
    steps: steps.map((s) => {
      const extra = (s.extra && typeof s.extra === 'object' ? s.extra : {}) as Record<string, unknown>
      return {
        id: clean(s.id),
        label: clean(s.label),
        state: STEP_STATES.includes(clean(s.state)) ? (clean(s.state) as StepState) : 'pending',
        detail: clean(s.detail),
        url: clean(extra.url),
        code: clean(extra.code),
      }
    }),
    log: Array.isArray(raw.log) ? (raw.log as unknown[]).map(clean).filter(Boolean) : [],
  }
}

export function mapSetup(raw: Record<string, unknown>): SetupStatus {
  const provs = (raw.providers && typeof raw.providers === 'object' ? raw.providers : {}) as Record<string, Record<string, unknown>>
  return {
    ready: raw.ready === true,
    providers: (['claude', 'codex'] as const)
      .filter((n) => provs[n])
      .map((n) => {
        const p = provs[n]
        return {
          name: n,
          label: clean(p.label) || n,
          installed: p.installed === true,
          signedIn: p.signed_in === true,
          path: clean(p.path),
          canInstall: p.can_install === true,
          how: clean(p.how),
          blocker: clean(p.blocker),
          job: p.job && typeof p.job === 'object' ? mapJob(p.job as Record<string, unknown>) : null,
        }
      }),
  }
}

/** `refresh` asks the CLIs themselves (slower); the chat gate reads without it. */
export const fetchSetup = async (refresh = false): Promise<SetupStatus> =>
  mapSetup(await api.get<Record<string, unknown>>(refresh ? `${BASE}?refresh=true` : BASE))
export const startInstall = async (provider: SetupProvider): Promise<SetupJob> =>
  mapJob(await api.post<Record<string, unknown>>(`${BASE}/${provider}/install`))
export const fetchJob = async (id: string): Promise<SetupJob> => mapJob(await api.get<Record<string, unknown>>(`${BASE}/jobs/${encodeURIComponent(id)}`))
export const stopJob = async (id: string): Promise<void> => {
  await api.del(`${BASE}/jobs/${encodeURIComponent(id)}`)
}

/** The routes that start a chat or a project, where a missing model stops the work: the gate asks there. */
export const CHAT_ROUTE = /^\/(project|team|raw|chat|new)(\/|$)/
export const SETUP_LINK = (provider?: SetupProvider): string => `/settings?group=setup${provider ? `&install=${provider}` : ''}`
