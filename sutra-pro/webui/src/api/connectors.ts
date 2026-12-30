/** Settings, Models: each maker in detail, its test, its program file, the sign-in of Codex.
 *
 *  The richer provider status the Connectors group draws (the shared ProviderStatus / api/live.ts drops the quota,
 *  plan and account this group needs). Shapes are the backend's own:
 *
 *    detail        GET  /api/connectors/status                          sutra_app/connectors/api.py:207 (router.py:154)
 *    test          POST /api/connectors/{provider}/test                 sutra_app/connectors/api.py:268
 *    cli path      PUT  /api/connectors/{provider}/path                 sutra_app/connectors/api.py:300 ({path: string|null})
 *    sign-in       POST /api/connectors/codex/sign-in                   sutra_app/connectors/api.py:281 -> {id, url, code, expires_in}
 *                  GET  /api/connectors/codex/sign-in/{id}              sutra_app/connectors/api.py:246 -> {state, reason}
 *                  DEL  /api/connectors/codex/sign-in/{id}              sutra_app/connectors/api.py:285 (204)
 */
import { api } from './client'
import { providerName } from './models'
import { clean, isObj, num, Refused } from './settings'

const CONNECTORS_PATH = '/api/connectors'
/** The providers whose CLI file can be chosen and that offer the device sign-in (connectors/bins.py:36 CHOOSABLE). */
export const CHOOSABLE = ['claude', 'codex'] as const

/** `HealthState.state` (connectors/health.py:51). */
export type Health = 'ok' | 'cooldown' | 'quota' | 'breaker' | 'signed_out' | 'missing' | 'unknown'
/** The health word the group shows (the task's Ready / Not signed in / Limited / Out of quota). */
export type ConnState = 'ready' | 'not_installed' | 'signed_out' | 'quota' | 'limited' | 'unknown'
export const CONN_STATE_LABEL: Record<ConnState, string> = {
  ready: 'Ready',
  not_installed: 'Not installed',
  signed_out: 'Not signed in',
  quota: 'Out of quota',
  limited: 'Limited',
  unknown: 'Unknown',
}

export interface QuotaWindow {
  key: string
  label: string
  /** a fraction 0..1 (0.62 = 62 %); null when the provider sent no figure (never shown as 0 %). */
  used: number | null
  /** epoch seconds, or null. */
  resetsAt: number | null
}
export interface ConnectorQuota {
  windows: QuotaWindow[]
  /** epoch seconds the book saw this snapshot; null when unknown. */
  seenAt: number | null
  planLabel: string
  account: string
  billing: 'subscription' | 'api_key' | 'unknown'
}
export interface ConnectorDetail {
  name: string
  label: string
  installed: boolean
  version: string
  signedIn: boolean
  method: string
  detail: string
  health: Health
  state: ConnState
  /** true when the provider has a CLI file to choose and the device sign-in (claude / codex). */
  choosable: boolean
  quota: ConnectorQuota | null
  today: { calls: number; tokens: number; usd: number }
}

/** `ProviderStatus` as GET /api/connectors/status serialises it (router.py:154). */
export interface LiveProvider {
  name?: string
  installed?: boolean
  version?: string | null
  signed_in?: boolean | null
  method?: string | null
  billing?: string
  plan_label?: string | null
  account?: string | null
  detail?: string
  health?: { state?: string; until?: number | null; reason?: string | null } | null
  quota?: {
    windows?: Array<{ key?: string; label?: string; used?: number | null; resets_at?: number | null }>
    seen_at?: number | null
    window?: string | null
    used?: number | null
    resets_at?: number | null
  } | null
  today?: { calls?: number; tokens?: number; usd?: number } | null
}

const HEALTHS: Health[] = ['ok', 'cooldown', 'quota', 'breaker', 'signed_out', 'missing']
const BILLINGS = ['subscription', 'api_key', 'unknown'] as const

/** Pure: install + sign-in + health → the one word the group shows. */
export function connState(p: { installed: boolean; signedIn: boolean; health: Health }): ConnState {
  if (!p.installed || p.health === 'missing') return 'not_installed'
  if (!p.signedIn || p.health === 'signed_out') return 'signed_out'
  if (p.health === 'quota') return 'quota'
  if (p.health === 'cooldown' || p.health === 'breaker') return 'limited'
  if (p.health === 'ok') return 'ready'
  return 'unknown'
}

/** Pure: the quota windows of one provider (every window with a figure), newest `seen_at`, and the plan line
 *  ("Claude Max, you@example.com, counted against your plan"). null when the provider sent no window. */
export function mapQuota(raw: LiveProvider['quota'], planLabel: string, account: string, billing: string): ConnectorQuota | null {
  if (!isObj(raw)) return null
  const list = Array.isArray(raw.windows) ? raw.windows.filter(isObj) : []
  let windows: QuotaWindow[] = list
    .map((w) => ({ key: clean(w.key), label: clean(w.label) || clean(w.key) || 'Limit', used: num(w.used), resetsAt: num(w.resets_at) }))
    .filter((w) => w.key !== '')
  // an older snapshot: only the one metering window (quota.window / used / resets_at)
  if (windows.length === 0 && num(raw.used) !== null) {
    const key = clean(raw.window).toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 40) || 'window'
    windows = [{ key, label: clean(raw.window) || 'Plan window', used: num(raw.used), resetsAt: num(raw.resets_at) }]
  }
  const bill = (BILLINGS as readonly string[]).includes(billing) ? (billing as ConnectorQuota['billing']) : 'unknown'
  if (windows.length === 0 && !planLabel && !account) return null
  return { windows, seenAt: num(raw.seen_at), planLabel, account, billing: bill }
}

const PROVIDER_LABEL = (name: string): string => providerName(name)

export function mapConnector(raw: LiveProvider): ConnectorDetail {
  const name = clean(raw.name)
  const installed = raw.installed === true
  const signedIn = raw.signed_in === true
  const hs = clean(raw.health?.state)
  const health: Health = (HEALTHS as string[]).includes(hs) ? (hs as Health) : 'unknown'
  const planLabel = clean(raw.plan_label)
  const account = clean(raw.account)
  const billing = clean(raw.billing)
  const t = isObj(raw.today) ? raw.today : {}
  return {
    name,
    label: PROVIDER_LABEL(name),
    installed,
    version: clean(raw.version),
    signedIn,
    method: clean(raw.method),
    detail: clean(raw.detail),
    health,
    state: connState({ installed, signedIn, health }),
    choosable: (CHOOSABLE as readonly string[]).includes(name),
    quota: mapQuota(raw.quota, planLabel, account, billing),
    today: { calls: Math.max(0, Math.floor(num(t.calls) ?? 0)), tokens: Math.max(0, Math.floor(num(t.tokens) ?? 0)), usd: num(t.usd) ?? 0 },
  }
}

/** GET /api/connectors/status → the providers (stub left out: it is the offline demo, not a connector the owner signs in to). */
export async function fetchConnectors(): Promise<ConnectorDetail[]> {
  const res = await api.get<{ providers?: LiveProvider[] }>(`${CONNECTORS_PATH}/status`)
  return (Array.isArray(res?.providers) ? res.providers : []).filter((p) => isObj(p) && clean(p.name) && clean(p.name) !== 'stub').map(mapConnector)
}

export interface TestResult {
  provider: string
  model: string
  seconds: number
  tokensIn: number
  tokensOut: number
  usd: number | null
  reply: string
}
/** `{ok, provider, model, seconds, tokens_in, tokens_out, usd, reply}` (api.py:277). */
export interface LiveTest {
  ok?: boolean
  provider?: string
  model?: string
  seconds?: number
  tokens_in?: number
  tokens_out?: number
  usd?: number | null
  reply?: string
}

/** POST /api/connectors/{provider}/test: one tiny "reply ok" call. A real model call — never fire it from a workflow;
 *  the Connectors group's button is the owner's own click, and the tests stub fetch. */
export async function testConnector(provider: string): Promise<TestResult> {
  if (!(CHOOSABLE as readonly string[]).includes(provider)) throw new Refused('That provider has no test.')
  const r = await api.post<LiveTest>(`${CONNECTORS_PATH}/${provider}/test`)
  return {
    provider: clean(r.provider) || provider,
    model: clean(r.model),
    seconds: num(r.seconds) ?? 0,
    tokensIn: Math.max(0, Math.floor(num(r.tokens_in) ?? 0)),
    tokensOut: Math.max(0, Math.floor(num(r.tokens_out) ?? 0)),
    usd: num(r.usd),
    reply: clean(r.reply),
  }
}

/** Pure: the sentence a finished test shows. */
export function testWords(t: TestResult): string {
  const cost = t.usd != null ? `, ${money(_cents(t.usd))}` : ''
  return `${providerName(t.provider)} answered in ${t.seconds.toFixed(1)}s on ${t.model || 'its model'} (${num(t.tokensIn + t.tokensOut)} tokens${cost}).`
}
const money = (usd: number): string => `$${usd.toFixed(2)}`
const _cents = (n: number): number => Math.round(n * 100) / 100

export const TEST_REFUSED: Partial<Record<number, string>> = {
  409: 'The test is not available while the app runs offline.',
  503: 'That provider is not configured. Check the routing policy.',
  429: 'The provider is rate limited right now. Wait a moment and try again.',
}

export interface CliPathResult {
  provider: string
  path: string
  installed: boolean
  signedIn: boolean
  detail: string
}
/** PUT /api/connectors/{provider}/path {path}: choose the CLI file (or forget it with null). The running router follows
 *  at once. A refused path is a 422 that names why. */
export async function saveCliPath(provider: string, path: string | null): Promise<CliPathResult> {
  if (!(CHOOSABLE as readonly string[]).includes(provider)) throw new Refused('That provider has no command-line file to choose.')
  const chosen = typeof path === 'string' ? path.trim() : null
  const r = await api.put<Record<string, unknown>>(`${CONNECTORS_PATH}/${provider}/path`, { path: chosen === '' ? null : chosen })
  return {
    provider: clean(r.provider) || provider,
    path: clean(r.path),
    installed: r.installed === true,
    signedIn: r.signed_in === true,
    detail: clean(r.detail),
  }
}
export const CLI_PATH_REFUSED: Partial<Record<number, string>> = {
  422: 'That file could not be used as the command: write the full path of the provider’s CLI, a file you can run.',
  404: 'That provider has no command-line file to choose.',
  409: 'Choosing the file of a CLI is not available while the app runs offline.',
}

/* ---- Codex device sign-in (codex.py CodexSignIn) ---- */
export type SignInState = 'pending' | 'signed_in' | 'failed' | 'expired'
export interface SignInStart {
  id: string
  url: string
  code: string
  /** seconds the one-time code is good for. */
  expiresIn: number
}
export interface SignInStatus {
  state: SignInState
  reason: string
}
const SIGN_IN_STATES: SignInState[] = ['pending', 'signed_in', 'failed', 'expired']

/** POST /api/connectors/codex/sign-in → {id, url, code, expires_in}. Starts `codex login --device-auth`. */
export async function startCodexSignIn(): Promise<SignInStart> {
  const r = await api.post<{ id?: string; url?: string; code?: string; expires_in?: number }>(`${CONNECTORS_PATH}/codex/sign-in`)
  const id = clean(r.id)
  if (!id) throw new Refused('The sign-in could not be started. Try again.')
  return { id, url: clean(r.url), code: clean(r.code), expiresIn: Math.max(0, Math.floor(num(r.expires_in) ?? 0)) }
}

/** GET /api/connectors/codex/sign-in/{id} → {state, reason}. Poll until signed_in, failed or expired. */
export async function pollCodexSignIn(id: string): Promise<SignInStatus> {
  const r = await api.get<{ state?: string; reason?: string | null }>(`${CONNECTORS_PATH}/codex/sign-in/${encodeURIComponent(id)}`)
  const state = (SIGN_IN_STATES as string[]).includes(clean(r.state)) ? (clean(r.state) as SignInState) : 'failed'
  return { state, reason: clean(r.reason) }
}

/** DELETE /api/connectors/codex/sign-in/{id}: stop a pending sign-in. */
export async function cancelCodexSignIn(id: string): Promise<void> {
  await api.del(`${CONNECTORS_PATH}/codex/sign-in/${encodeURIComponent(id)}`)
}

export const SIGN_IN_REFUSED: Partial<Record<number, string>> = {
  409: 'The device sign-in is not available while the app runs offline.',
  503: 'Codex is not configured. Check the routing policy.',
}
