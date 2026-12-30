/** Settings, Models: the routing policy (GET/PUT /api/connectors/policy) and the model list (GET /api/connectors/models), sutra_app/connectors/api.py. */
import { api } from './client'
import { clean, isObj, Refused } from './settings'

const POLICY_PATH = '/api/connectors/policy'
const MODELS_PATH = '/api/connectors/models'

/** `Effort` (sutra_app/connectors/models.py:29). The app shows them by these very names, the ones Claude uses. */
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]
export const isEffort = (v: unknown): v is Effort => typeof v === 'string' && (EFFORTS as readonly string[]).includes(v)

const PROVIDER_NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex' }
export const providerName = (p: string): string => PROVIDER_NAMES[p] ?? (p ? p[0].toUpperCase() + p.slice(1) : 'Provider')

/** `RoutingPolicy` (connectors/policy.py:186) as GET /api/connectors/policy answers it. The model is closed and a PUT
 *  replaces the whole policy, so every key is carried through untouched. */
export interface LivePolicy {
  version?: number
  providers?: Record<string, { enabled?: boolean; model?: string; [key: string]: unknown }>
  defaults?: { order?: string[]; effort_text?: string; [key: string]: unknown }
  [key: string]: unknown
}

/** `ModelInfo` (connectors/models.py:196) plus the `provider` the union of GET /api/connectors/models adds (api.py:225). */
export interface LiveModelInfo {
  slug?: string
  label?: string
  efforts?: string[]
  note?: string
  group?: string
  provider?: string
  context_window?: number | null
  images?: boolean
  listed?: boolean
}

export interface ModelChoice {
  slug: string
  label: string
  note: string
  group: 'main' | 'more'
  efforts: Effort[]
}
export type ModelsByProvider = Record<string, ModelChoice[]>
export interface ModelsData {
  policy: LivePolicy
  models: ModelsByProvider
}

/** Pure: the union of every provider's models → by provider. A model that lists no effort takes all five
 *  (model_catalog.efforts_of). A provider that could not list (not signed in) is simply absent. */
export function groupModels(list: LiveModelInfo[]): ModelsByProvider {
  const out: ModelsByProvider = {}
  for (const m of list) {
    if (!isObj(m)) continue
    const provider = clean(m.provider)
    const slug = clean(m.slug)
    if (!provider || !slug) continue
    const efforts = Array.isArray(m.efforts) ? m.efforts.filter(isEffort) : []
    ;(out[provider] ??= []).push({
      slug,
      label: clean(m.label) || slug,
      note: clean(m.note),
      group: m.group === 'more' ? 'more' : 'main',
      efforts: efforts.length ? efforts : [...EFFORTS],
    })
  }
  return out
}

/** The providers of a policy in the order they are tried: `defaults.order` first, then any other (never `stub`). */
export function policyOrder(policy: LivePolicy): string[] {
  const have = Object.keys(policy.providers ?? {}).filter((n) => n !== 'stub')
  const listed = Array.isArray(policy.defaults?.order) ? (policy.defaults?.order ?? []) : []
  const order = listed.filter((n, i) => have.includes(n) && listed.indexOf(n) === i)
  const rest = have.filter((n) => !order.includes(n))
  const known = ['claude', 'codex'].filter((n) => rest.includes(n))
  return [...order, ...known, ...rest.filter((n) => !known.includes(n)).sort()]
}

export interface ModelRow {
  provider: string
  name: string
  enabled: boolean
  /** 0 = tried first, 1 = second …; -1 while it is off. */
  rank: number
  model: string
  main: ModelChoice[]
  more: ModelChoice[]
  /** false when the provider listed no models (it is not signed in, or the list could not be read). */
  listed: boolean
  /** the chosen model's one-line note, when the provider gives one. */
  note: string
}

/** Pure: one row per provider of the policy. The saved model is always an option, so the select never shows a model the
 *  policy does not hold. */
export function modelRows(policy: LivePolicy, models: ModelsByProvider): ModelRow[] {
  const order = policyOrder(policy)
  const on = order.filter((n) => policy.providers?.[n]?.enabled === true)
  return order.map((provider) => {
    const entry = policy.providers?.[provider] ?? {}
    const model = clean(entry.model)
    const list = models[provider] ?? []
    const main = list.filter((m) => m.group === 'main')
    const more = list.filter((m) => m.group === 'more')
    if (model && !list.some((m) => m.slug === model)) {
      main.unshift({ slug: model, label: model, note: '', group: 'main', efforts: [...EFFORTS] })
    }
    return {
      provider,
      name: providerName(provider),
      enabled: entry.enabled === true,
      rank: on.indexOf(provider),
      model,
      main,
      more,
      listed: list.length > 0,
      note: list.find((m) => m.slug === model)?.note ?? '',
    }
  })
}

/** The effort a new chat starts with when it has none of its own (`defaults.effort_text`, policy.py:78; the router's
 *  chat_start takes `spec.effort or resolved.effort`, router.py:956). The server's default is high. */
export function policyEffort(policy: LivePolicy): Effort {
  const e = policy.defaults?.effort_text
  return isEffort(e) ? e : 'high'
}

/** What the Models group changes: the first provider, a provider's switch, a provider's model, the default effort. */
export interface PolicyEdits {
  first?: string
  enabled?: Record<string, boolean>
  model?: Record<string, string>
  effort?: string
}

/** Pure: the whole policy with only defaults.order, providers.<p>.enabled, providers.<p>.model and defaults.effort_text
 *  changed. Everything else (rules, rates, timeouts, the sandbox, keys this page does not know) is copied as it was. */
export function policyBody(policy: LivePolicy, edits: PolicyEdits): LivePolicy {
  const body = JSON.parse(JSON.stringify(policy)) as LivePolicy
  const providers = body.providers ?? {}
  for (const [p, on] of Object.entries(edits.enabled ?? {})) {
    if (isObj(providers[p]) && typeof on === 'boolean') providers[p].enabled = on
  }
  for (const [p, m] of Object.entries(edits.model ?? {})) {
    if (isObj(providers[p]) && typeof m === 'string') providers[p].model = clean(m)
  }
  if (edits.first && isObj(providers[edits.first])) {
    const d = (body.defaults ??= {})
    const order = Array.isArray(d.order) ? d.order : []
    d.order = [edits.first, ...order.filter((n) => n !== edits.first)]
  }
  if (isEffort(edits.effort)) (body.defaults ??= {}).effort_text = edits.effort
  return body
}

/** Pure: the sentence for an edit refused before anything is sent; '' when it is fine. The server checks again. */
export function policyProblem(policy: LivePolicy | null, edits: PolicyEdits): string {
  if (!policy || !isObj(policy.providers) || !isObj(policy.defaults)) return 'The model settings are not loaded yet.'
  const body = policyBody(policy, edits)
  const names = Object.keys(body.providers ?? {}).filter((n) => n !== 'stub')
  if (!names.some((n) => body.providers?.[n]?.enabled === true)) return 'At least one model must stay on, or nothing could answer.'
  if (edits.first && body.providers?.[edits.first]?.enabled !== true) return `Turn ${providerName(edits.first)} on before making it first.`
  for (const [p, m] of Object.entries(edits.model ?? {})) {
    if (!clean(m)) return `Choose a model for ${providerName(p)}.`
  }
  if (edits.effort !== undefined && !isEffort(edits.effort)) return 'Choose an effort: low, medium, high, extra high or max.'
  return ''
}

/** GET the policy in force and every provider's models (a provider that cannot list is left out; the list failing
 *  altogether leaves each select with its saved model alone). */
export async function fetchModels(): Promise<ModelsData> {
  const [policy, models] = await Promise.all([
    api.get<LivePolicy>(POLICY_PATH),
    api
      .get<{ models?: LiveModelInfo[] }>(MODELS_PATH)
      .then((a) => groupModels(Array.isArray(a?.models) ? a.models : []))
      .catch((): ModelsByProvider => ({})),
  ])
  if (!isObj(policy) || !isObj(policy.providers) || !isObj(policy.defaults)) throw new Refused('The routing policy could not be read.')
  return { policy, models }
}

/** A real read-modify-write: the stored policy is read again and the edit goes on top of THAT (a PUT replaces the whole
 *  policy, so an older copy would undo another window's save). Answers the policy now stored. */
export async function savePolicy(edits: PolicyEdits): Promise<LivePolicy> {
  const current = await api.get<LivePolicy>(POLICY_PATH)
  const problem = policyProblem(current, edits)
  if (problem) throw new Refused(problem)
  return api.put<LivePolicy>(POLICY_PATH, policyBody(current, edits))
}

export const POLICY_REFUSED: Partial<Record<number, string>> = {
  422: 'That choice was refused by the routing policy check. Reload Settings and try again.',
}
