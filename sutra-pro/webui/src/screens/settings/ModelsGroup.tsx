import type { ReactElement } from 'react'
import type { ProviderStatus } from '../../api/types'
import {
  EFFORTS,
  EFFORT_LABEL,
  POLICY_REFUSED,
  failureWords,
  firstModelNote,
  modelRows,
  policyEffort,
  policyProblem,
  providerReady,
  savePolicy,
} from '../../api/settings'
import type { ModelChoice, ModelRow, PolicyEdits } from '../../api/settings'
import { useModels, useWriter } from '../../hooks/useSettings'
import { Group, LoadState, Switch, WriteLine } from './parts'

const RANK_WORD = ['First', 'Second', 'Third', 'Fourth']

function option(m: ModelChoice): ReactElement {
  return (
    <option key={m.slug} value={m.slug}>
      {m.label}
    </option>
  )
}

/** Models: which provider is tried first, which are on, the model of each, and the effort a new chat starts with.
 *  The routing policy (GET /api/connectors/policy), changed by a read-modify-write PUT; the model lists come from
 *  GET /api/connectors/models. Every change saves at once, like the old Default model group. */
export function ModelsGroup({ providers }: { providers: ProviderStatus[] | null }): ReactElement {
  const res = useModels()
  const w = useWriter()
  const data = res.state.status === 'ready' ? res.state.data : null
  const rows = data ? modelRows(data.policy, data.models) : []
  const note = firstModelNote(rows, providers)

  const change = (edits: PolicyEdits, saved: string): void => {
    if (!data) return
    const problem = policyProblem(data.policy, edits)
    if (problem) {
      w.say('error', problem)
      return
    }
    void w.run(
      () => savePolicy(edits),
      (policy) => {
        res.replace({ policy, models: data.models })
        return saved
      },
      (err) => failureWords(err, 'That choice could not be saved. Try again.', POLICY_REFUSED),
    )
  }

  const card = (row: ModelRow): ReactElement => {
    const ready = providerReady(providers?.find((p) => p.name === row.provider))
    const dot = !row.enabled ? 'idle' : ready === false ? 'warn' : ready === true ? 'ok' : 'idle'
    const id = `sg-model-${row.provider}`
    return (
      <div className="set-prov card sg-model" key={row.provider} data-provider={row.provider}>
        <div className="set-prov-hd">
          <span className={`set-dot ${dot}`} />
          <span className="set-prov-name">{row.name}</span>
          <span className={`set-prov-state ${row.rank === 0 ? 'sg-first' : ''}`}>
            {row.rank < 0 ? 'Off' : (RANK_WORD[row.rank] ?? `Number ${row.rank + 1}`)}
          </span>
        </div>
        {row.rank === 0 && note && <div className="set-prov-detail sg-warn-text">{note}</div>}
        <div className="sg-row">
          <label className="sg-label" htmlFor={id}>
            Model
          </label>
          <select
            id={id}
            className="sg-select sg-grow"
            value={row.model}
            disabled={w.busy}
            onChange={(e) => {
              const picked = e.target.value
              const label = [...row.main, ...row.more].find((m) => m.slug === picked)?.label ?? picked
              change({ model: { [row.provider]: picked } }, `Saved. ${row.name} uses ${label} from the next call.`)
            }}
          >
            {row.main.map(option)}
            {row.more.length > 0 && <optgroup label="More models">{row.more.map(option)}</optgroup>}
          </select>
        </div>
        {row.note && <div className="sg-hint">{row.note}</div>}
        {!row.listed && <div className="sg-hint">{row.name} lists its models once it is installed and signed in.</div>}
        <div className="sg-row sg-model-acts card-foot">
          <Switch
            checked={row.enabled}
            disabled={w.busy}
            label="On"
            ariaLabel={`${row.name} on`}
            onChange={(on) => change({ enabled: { [row.provider]: on } }, on ? `Saved. ${row.name} is on.` : `Saved. ${row.name} is off.`)}
          />
          <button
            type="button"
            className="btn ghost sg-btn"
            disabled={w.busy || !row.enabled || row.rank === 0}
            onClick={() => change({ first: row.provider }, `Saved. ${row.name} is tried first.`)}
          >
            Make first
          </button>
        </div>
      </div>
    )
  }

  return (
    <Group
      id="models"
      title="Models"
      lede="Sutra Pro tries the first model that is on, and the next one when it cannot answer. A chat, run or team you gave its own pick keeps it. Changes apply from the next call."
    >
      <LoadState state={res.state} what="the model settings" onRetry={() => void res.reload()} />
      {data && (
        <>
          <div className="set-provs">{rows.map(card)}</div>
          <div className="sg-row sg-effort">
            <label className="sg-label" htmlFor="sg-effort">
              Effort for new chats
            </label>
            <select
              id="sg-effort"
              className="sg-select"
              value={policyEffort(data.policy)}
              disabled={w.busy}
              onChange={(e) => change({ effort: e.target.value }, 'Saved. New chats start with this effort.')}
            >
              {EFFORTS.map((e) => (
                <option key={e} value={e}>
                  {EFFORT_LABEL[e]}
                </option>
              ))}
            </select>
            <span className="sg-hint">Used when a chat has no effort of its own. Codex uses the nearest level its model supports.</span>
          </div>
          <WriteLine note={w.note} />
        </>
      )}
    </Group>
  )
}
