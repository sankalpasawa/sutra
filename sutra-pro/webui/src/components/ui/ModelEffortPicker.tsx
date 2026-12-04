/** ModelEffortPicker — the model + effort selects that sit under a chat's provider pill (the React port of the old
 *  model_pick.js). Give it the chat's `sid` and the `pill` for the provider the chat is pinned to (one of
 *  GET /api/chats/{sid}/providers, api/chatModel.ts). One select changes one thing: a model change keeps the stored
 *  effort, an effort change keeps the model (PUT /api/chats/{sid}/choice). A pill that still runs on the other
 *  provider (`canPick === false`) shows a waiting note; a pill that is not ready shows nothing.
 *
 *  `onChoice` fires after a saved change so the host can refresh its pills. Writes go through the LIVE guard of
 *  useWriter: outside the served app nothing is sent and a line says so. */
import { useState } from 'react'
import type { ReactElement } from 'react'
import { CHOICE_REFUSED, chooseModel, effortsOf } from '../../api/chatModel'
import type { ChoiceResult, ProviderPill } from '../../api/chatModel'
import { EFFORT_LABEL, failureWords } from '../../api/settings'
import type { Effort } from '../../api/settings'
import { useWriter } from '../../hooks/useSettings'
import { WriteLine } from '../../screens/settings/parts'

export function ModelEffortPicker({
  sid,
  pill,
  onChoice,
}: {
  sid: string
  pill: ProviderPill
  onChoice?: (choice: ChoiceResult) => void
}): ReactElement | null {
  const w = useWriter()
  const [model, setModel] = useState(pill.model)
  const [effort, setEffort] = useState(pill.effort)

  if (!pill.ready || pill.options.length === 0) return null
  if (!pill.canPick) {
    return (
      <div className="cpick" data-provider={pill.name}>
        <span className="cpick-note">
          The model and effort of {pill.label} can be chosen after your next message: this chat still runs on the other model.
        </span>
      </div>
    )
  }

  const main = pill.options.filter((o) => o.group !== 'more')
  const more = pill.options.filter((o) => o.group === 'more')
  const known = pill.options.some((o) => o.slug === model)
  const allowed = effortsOf(pill.options, model)
  const note = pill.options.find((o) => o.slug === model)?.note ?? ''

  const save = (change: { model?: string } | { effort?: string }, said: string): void => {
    void w.run(
      () => chooseModel(sid, pill.name, change),
      (c) => {
        setModel(c.model || model)
        setEffort(c.effort)
        onChoice?.(c)
        return said
      },
      (err) => failureWords(err, 'That choice could not be saved. Try again.', CHOICE_REFUSED),
    )
  }

  const modelId = `cpick-model-${pill.name}`
  const effortId = `cpick-effort-${pill.name}`
  return (
    <div className="cpick" data-provider={pill.name}>
      <label className="cpick-l" htmlFor={modelId}>
        Model
        <select
          id={modelId}
          className="cpick-model sg-select"
          value={model}
          disabled={w.busy}
          onChange={(e) => {
            const picked = e.target.value
            setModel(picked)
            const label = pill.options.find((o) => o.slug === picked)?.label ?? picked
            save({ model: picked }, `${pill.label} uses ${label} from the next message.`)
          }}
        >
          {!known && model !== '' && <option value={model}>{model}</option>}
          {main.map((o) => (
            <option key={o.slug} value={o.slug} title={o.note || undefined}>
              {o.label}
              {o.note ? ` — ${o.note}` : ''}
            </option>
          ))}
          {more.length > 0 && (
            <optgroup label="More models">
              {more.map((o) => (
                <option key={o.slug} value={o.slug} title={o.note || undefined}>
                  {o.label}
                  {o.note ? ` — ${o.note}` : ''}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <label className="cpick-l" htmlFor={effortId}>
        Effort
        <select
          id={effortId}
          className="cpick-effort sg-select"
          value={allowed.includes(effort as Effort) ? effort : ''}
          disabled={w.busy}
          onChange={(e) => {
            const picked = e.target.value
            setEffort(picked)
            save({ effort: picked }, `${pill.label} uses ${EFFORT_LABEL[picked as Effort] ?? picked} effort from the next message.`)
          }}
        >
          <option value="">Default</option>
          {allowed.map((eff) => (
            <option key={eff} value={eff}>
              {EFFORT_LABEL[eff]}
            </option>
          ))}
        </select>
      </label>
      {note && <span className="cpick-note">{note}</span>}
      <WriteLine note={w.note} />
    </div>
  )
}
