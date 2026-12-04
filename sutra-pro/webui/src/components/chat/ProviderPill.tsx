/** ProviderPill.tsx — the provider buttons (Claude / Codex) of a chat, with a model select and an
 *  effort select for the pinned provider. Migration of chat_pill.js + model_pick.js. Each control is
 *  real: a provider button pins it (PUT /choice provider), a select pins the model or effort; a
 *  provider that cannot run is shown disabled with its reason. */
import type { ChangeEvent, ReactElement } from 'react'
import { EFFORTS, PROVIDER_NAMES, choiceForSelect } from '../../api/chat'
import type { Effort, ProviderPill as Pill, ProvidersOut } from '../../api/chat'

const label = (name: string): string => PROVIDER_NAMES[name] ?? name

function ModelPicker({ pill, onChange }: { pill: Pill; onChange: (which: 'model' | 'effort', value: string) => void }): ReactElement | null {
  const options = (pill.model_options ?? []).filter((o) => (o.slug ?? '').trim() !== '')
  if (options.length === 0) return null
  if (pill.can_pick === false) {
    return (
      <div className="lc-pick">
        <span className="lc-pick-note">
          The model and effort of {label(pill.name)} can be chosen after your next message: this chat still runs on the other model.
        </span>
      </div>
    )
  }
  const chosenModel = (pill.chat_model ?? pill.model ?? '').trim()
  const main = options.filter((o) => (o.group ?? '') !== 'more')
  const more = options.filter((o) => (o.group ?? '') === 'more')
  const known = options.some((o) => o.slug === chosenModel)
  const found = options.find((o) => o.slug === chosenModel)
  const allowed = (found?.efforts?.filter((e) => EFFORTS.includes(e)) ?? EFFORTS) as readonly Effort[]
  const nowEffort = (pill.chat_effort ?? '') as string
  const staleEffort = nowEffort !== '' && !allowed.includes(nowEffort as Effort)
  return (
    <div className="lc-pick">
      <label className="lc-pick-l">
        <span>Model</span>
        <select
          className="lc-pick-model"
          value={chosenModel}
          aria-label={`Model for ${label(pill.name)}`}
          onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange('model', e.target.value)}
        >
          {!known && chosenModel !== '' && <option value={chosenModel}>{chosenModel}</option>}
          {main.map((o) => (
            <option key={o.slug} value={o.slug} title={o.note}>
              {o.label || o.slug}
              {o.note ? ` — ${o.note}` : ''}
            </option>
          ))}
          {more.length > 0 && (
            <optgroup label="More models">
              {more.map((o) => (
                <option key={o.slug} value={o.slug} title={o.note}>
                  {o.label || o.slug}
                  {o.note ? ` — ${o.note}` : ''}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <label className="lc-pick-l">
        <span>Effort</span>
        <select
          className="lc-pick-effort"
          value={nowEffort}
          aria-label={`Effort for ${label(pill.name)}`}
          onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange('effort', e.target.value)}
        >
          <option value="">Default</option>
          {staleEffort && <option value={nowEffort}>{nowEffort} (nearest this model accepts is used)</option>}
          {allowed.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function ProviderPill({
  providers,
  onChoose,
}: {
  providers: ProvidersOut
  onChoose: (body: { provider: string | null; model?: string; effort?: Effort }) => void
}): ReactElement {
  const chosen = providers.chosen
  const chosenPill = providers.providers.find((p) => p.name === (chosen ?? providers.effective.provider))
  const onSelect = (which: 'model' | 'effort', value: string): void => {
    if (!chosenPill) return
    const body = choiceForSelect(providers.providers, which, chosenPill.name, value)
    if (body) onChoose(body)
  }
  const eff = providers.effective
  return (
    <div className="lc-pill" aria-label="Model provider">
      <div className="lc-pill-row">
        {providers.providers.map((p) => (
          <button
            key={p.name}
            type="button"
            className={`lc-prov${p.name === chosen ? ' on' : ''}${p.ready ? '' : ' off'}`}
            aria-pressed={p.name === chosen}
            disabled={!p.ready}
            title={p.ready ? (p.model ?? undefined) : p.why_not}
            onClick={() => onChoose({ provider: p.name })}
          >
            {label(p.name)}
          </button>
        ))}
        {chosen && (
          <button type="button" className="lc-prov-clear" onClick={() => onChoose({ provider: null })} title="Use the default for this chat">
            Reset
          </button>
        )}
      </div>
      {eff.provider && (
        <div className="lc-pill-eff">
          Runs on {label(eff.provider)} {eff.model ? `· ${eff.model}` : ''} {eff.effort ? `· ${eff.effort}` : ''}
          {eff.source && eff.source !== 'own' ? ` (from the ${eff.source})` : ''}
        </div>
      )}
      {chosenPill && <ModelPicker pill={chosenPill} onChange={onSelect} />}
    </div>
  )
}
