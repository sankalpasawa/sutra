/** The first-run welcome card (old welcome.js, backend sutra_app/ops/welcome.py). Four facts read
 *  from this machine; the owner's "Got it" is stored on the server so it never comes back. No field
 *  is invented — the wire is:
 *
 *    GET  /api/ops/welcome       -> {seen, facts: {models, data, egress, autonomy} | null}   welcome.py:118-126 (read, no token)
 *    POST /api/ops/welcome/seen  {} -> {seen: true}                                          welcome.py:128-132 (token)
 *
 *  A read failure is treated as "nothing to show" (a card must never break the page, welcome.js load).
 */
import { api } from './client'

/** One model row (welcome.py _model_row): `ready`, the offline `stub`, or a reason + the doctor's fix. */
export interface WelcomeModel {
  name: string
  state: 'ready' | 'stub' | 'blocked' | 'not_ready'
  why: string
  fix: string
}

export interface WelcomeData {
  dir: string
  db_bytes: number
  free_bytes: number
  backup: string
}

export interface WelcomeEgress {
  scrub?: boolean
  api_key_refused?: boolean
  only_your_cli?: boolean
  auto_update?: { on?: boolean; desktop?: boolean } | null
}

export interface WelcomeAutonomy {
  budget: number | null
  usd_budget: number | null
  send_mode: string | null
  asks: boolean
}

export interface WelcomeFacts {
  models: WelcomeModel[]
  data: WelcomeData
  egress: WelcomeEgress
  autonomy: WelcomeAutonomy
}

export interface WelcomeState {
  seen: boolean
  facts: WelcomeFacts | null
}

/** Display names (welcome.js NAMES). */
export const MODEL_NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex', stub: 'The built-in stub' }
export const modelName = (n: string): string => MODEL_NAMES[n] ?? n

/** Sizes in words (welcome.js humanBytes). A non-number is "unknown". */
export function humanBytes(n: unknown): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return 'unknown'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${i === 0 ? String(Math.round(v)) : v.toFixed(1)} ${units[i]}`
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** GET /api/ops/welcome — whether the owner has said Got it, and the facts (null when seen or
 *  unreadable). Any failure resolves to {seen:true, facts:null} so the card simply does not show. */
export async function fetchWelcome(): Promise<WelcomeState> {
  try {
    const got = await api.get<unknown>('/api/ops/welcome')
    if (isObj(got) && typeof got.seen === 'boolean') {
      return { seen: got.seen, facts: isObj(got.facts) ? (got.facts as unknown as WelcomeFacts) : null }
    }
    return { seen: true, facts: null }
  } catch {
    return { seen: true, facts: null }
  }
}

/** POST /api/ops/welcome/seen {} — the owner's "Got it", stored once. Returns false on a failure
 *  (the card still closes: the owner did say it). */
export async function acknowledgeWelcome(): Promise<boolean> {
  try {
    const got = await api.post<{ seen?: boolean }>('/api/ops/welcome/seen', {})
    return isObj(got) && got.seen === true
  } catch {
    return false
  }
}
