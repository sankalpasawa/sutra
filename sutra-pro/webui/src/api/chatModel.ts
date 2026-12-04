/** The per-chat model + effort picker that sits under a chat's provider pill (old model_pick.js).
 *
 *    GET /api/chats/{sid}/providers   -> {providers: ProviderPill[], chosen, effective, ...}   sutra_app/orchestrator/api/chat_v2.py:161
 *    PUT /api/chats/{sid}/choice {provider, model?, effort?} -> {session_id, provider, model, effort, source, effective}   chat_v2.py:186
 *
 *  One select changes one thing at a time: a model change keeps the stored effort (the server does), an effort change
 *  keeps the model. A pill that is not `ready`, or whose `can_pick` is false (this chat still runs on the other
 *  provider), shows no picker (or a waiting note). Shapes are the backend's own (ProviderPill, chat_models.py:36;
 *  ModelOption, model_catalog.py). */
import { api } from './client'
import { EFFORTS, type Effort, isEffort, providerName } from './settings'

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const clean = (v: unknown): string =>
  (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export interface ModelOption {
  slug: string
  label: string
  note: string
  group: 'main' | 'more'
  efforts: Effort[]
}
export interface ProviderPill {
  name: string
  label: string
  ready: boolean
  whyNot: string
  /** the chat's chosen model (its own, else the policy's). */
  model: string
  /** the chat's own effort, or '' for the default. */
  effort: string
  /** false when the chat still runs on the other provider: the picker waits for the next message. */
  canPick: boolean
  chosen: boolean
  options: ModelOption[]
}

/** `ProviderPill` of GET /api/chats/{sid}/providers. */
export interface LivePill {
  name?: string
  ready?: boolean
  why_not?: string
  model?: string | null
  chat_model?: string | null
  chat_effort?: string | null
  can_pick?: boolean
  chosen?: boolean
  model_options?: Array<{ slug?: string; label?: string; note?: string; group?: string; efforts?: string[] }>
}

export function mapOption(raw: { slug?: string; label?: string; note?: string; group?: string; efforts?: string[] }): ModelOption | null {
  const slug = clean(raw?.slug)
  if (!slug) return null
  const efforts = Array.isArray(raw.efforts) ? raw.efforts.filter(isEffort) : []
  return {
    slug,
    label: clean(raw.label) || slug,
    note: clean(raw.note),
    group: raw.group === 'more' ? 'more' : 'main',
    efforts: efforts.length ? efforts : [...EFFORTS],
  }
}

export function mapPill(raw: LivePill): ProviderPill {
  const name = clean(raw.name)
  const options = (Array.isArray(raw.model_options) ? raw.model_options : []).map(mapOption).filter((o): o is ModelOption => o !== null)
  return {
    name,
    label: providerName(name),
    ready: raw.ready === true,
    whyNot: clean(raw.why_not),
    model: clean(raw.chat_model) || clean(raw.model),
    effort: clean(raw.chat_effort),
    canPick: raw.can_pick !== false,
    chosen: raw.chosen === true,
    options,
  }
}

/** The efforts a model accepts (its own list, else all five). */
export function effortsOf(options: ModelOption[], slug: string): Effort[] {
  const found = options.find((o) => o.slug === slug)
  return found && found.efforts.length ? found.efforts : [...EFFORTS]
}

export const fetchChatProviders = async (sid: string): Promise<ProviderPill[]> => {
  const res = await api.get<{ providers?: LivePill[] }>(`/api/chats/${encodeURIComponent(sid)}/providers`)
  return (Array.isArray(res?.providers) ? res.providers : []).filter(isObj).map(mapPill).filter((p) => p.name !== '')
}

export interface ChoiceResult {
  provider: string
  model: string
  effort: string
  source: string
}
/** `{session_id, provider, model, effort, source, effective}` (chat_v2.py:223). */
export interface LiveChoice {
  provider?: string | null
  model?: string | null
  effort?: string | null
  source?: string
}

/** PUT /api/chats/{sid}/choice. `change` is {model} or {effort}: one at a time, so a model change never re-sends the
 *  effort (the server keeps the stored one), and vice versa. */
export async function chooseModel(sid: string, provider: string, change: { model?: string } | { effort?: string }): Promise<ChoiceResult> {
  const body: { provider: string; model?: string; effort?: string } = { provider }
  if ('model' in change && typeof change.model === 'string' && clean(change.model)) body.model = clean(change.model)
  else if ('effort' in change && isEffort(change.effort)) body.effort = change.effort
  const r = await api.put<LiveChoice>(`/api/chats/${encodeURIComponent(sid)}/choice`, body)
  return { provider: clean(r.provider), model: clean(r.model), effort: clean(r.effort), source: clean(r.source) }
}

export const CHOICE_REFUSED: Partial<Record<number, string>> = {
  422: 'That model or effort could not be used by this provider. Choose another.',
}
