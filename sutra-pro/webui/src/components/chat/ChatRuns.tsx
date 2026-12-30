import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { EFFORTS, PROVIDER_NAMES, choiceForSelect } from '../../api/chat'
import type { Effort, ProvidersOut } from '../../api/chat'
import { Select } from '../ui/controls'

const named = (provider: string): string => PROVIDER_NAMES[provider] ?? provider
type Choice = { provider: string | null; model?: string; effort?: Effort }
const FROM: Record<string, string> = { run: 'As this run', team: 'As the project' }

/** What a chat runs on: one select for the model, one for how hard it thinks (`PUT /api/chats/{sid}/choice`). A model that cannot run now is
 *  there with the reason, and cannot be chosen. The first choice gives the chat back to what it would run on by itself. The effort levels keep
 *  the names Claude gives them: low, medium, high, xhigh, max. */
export function ChatRuns({ providers, load, onChoose }: { providers: ProvidersOut | undefined; load: () => void; onChoose: (body: Choice) => Promise<void> }): ReactElement {
  const [refused, setRefused] = useState(false)
  useEffect(load, [load])
  if (!providers) return <span className="k-t12 k-m">Reading what it runs on…</span>

  const now = providers.effective
  const pill = providers.providers.find((p) => p.name === (providers.chosen ?? now.provider))
  const model = (pill?.chat_model ?? pill?.model ?? '').trim()
  const own = providers.chosen !== null && pill ? `${pill.name}|${model}` : ''
  const rows = providers.providers.flatMap((p) => {
    if (!p.ready) return [{ value: `${p.name}|`, label: `${named(p.name)}: ${p.why_not ?? 'not ready'}`, disabled: true }]
    const models = (p.model_options ?? []).filter((o) => (o.slug ?? '').trim() !== '')
    return models.length ? models.map((o) => ({ value: `${p.name}|${o.slug}`, label: `${named(p.name)}, ${o.label || o.slug}` })) : [{ value: `${p.name}|`, label: named(p.name) }]
  })
  if (own && !rows.some((r) => r.value === own)) rows.push({ value: own, label: `${named(own.split('|')[0])}, ${model || 'its own model'}` })
  const allowed = (pill?.model_options?.find((o) => o.slug === model)?.efforts ?? EFFORTS).filter((e) => EFFORTS.includes(e))
  const effort = pill?.chat_effort ?? ''
  const efforts = effort && !allowed.includes(effort) ? [effort, ...allowed] : allowed

  const choose = (body: Choice): void => {
    setRefused(false)
    onChoose(body).catch(() => setRefused(true))
  }
  return (
    <>
      <span className="k-row" style={{ gap: 8 }}>
        <span className="k-t12 k-m">
          Model
          <Select
          small
          width={172}
          label="Model of this chat"
          value={own}
          options={[{ value: '', label: `${FROM[now.source ?? ''] ?? 'As in the settings'}${own || !now.provider ? '' : `: ${named(now.provider)}`}` }, ...rows]}
          onChange={(v) => {
            const [provider, slug] = v.split('|')
            choose(provider ? { provider, ...(slug ? { model: slug } : {}) } : { provider: null })
          }}
        />
        </span>
        <span className="k-t12 k-m">
          Effort
        <Select
          small
          width={112}
          label="Effort of this chat"
          value={effort}
          disabled={!pill || pill.can_pick === false}
          options={[...(effort ? [] : [{ value: '', label: 'Default' }]), ...efforts.map((e) => ({ value: e as string, label: e.charAt(0).toUpperCase() + e.slice(1) }))]}
          onChange={(v) => {
            const body = pill ? choiceForSelect(providers.providers, 'effort', pill.name, v) : null
            if (body) choose(body)
          }}
        />
        </span>
      </span>
      {refused && (
        <span className="k-t12 k-bad" role="alert">
          That was not kept. Try again.
        </span>
      )}
      {pill?.can_pick === false && <span className="k-t12 k-m">{named(pill.name)} takes over with your next message. Its model and effort can be chosen after that.</span>}
    </>
  )
}
