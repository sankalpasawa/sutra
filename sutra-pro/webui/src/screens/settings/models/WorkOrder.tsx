import type { ReactElement } from 'react'
import { modelRows, POLICY_REFUSED, policyEffort, policyProblem, savePolicy } from '../../../api/models'
import { failureWords } from '../../../api/settings'
import type { Effort, ModelRow, ModelsData, PolicyEdits } from '../../../api/models'
import { Button } from '../../../components/ui/Button'
import { Seg, Select, Switch } from '../../../components/ui/controls'
import { useWriter } from '../../../hooks/useSettings'
import { Part, problemOf, Said, Setting } from '../../../components/ui/settings'
import type { Maker } from './modelWords'

const EFFORT_WORDS: ReadonlyArray<{ value: Effort; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Middle' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra high' },
  { value: 'max', label: 'Max' },
]

function roleOf(row: ModelRow, rows: ModelRow[], makers: Maker[]): string {
  const maker = makers.find((m) => m.name === row.provider)
  if (maker && !maker.installed) return 'waits until it is set up'
  if (maker && !maker.signedIn) return 'waits until it is signed in'
  if (!row.enabled) return 'off: it gets no work'
  if (row.rank === 0) return 'plans, builds, talks to you'
  return `steps in when ${rows.find((r) => r.rank === 0)?.name ?? 'the first'} cannot`
}

/** Who does the work: the order of the makers, the model of each, and how long a new chat thinks. Every change is saved at once. */
export function WorkOrder({ data, makers, onSaved }: { data: ModelsData; makers: Maker[]; onSaved: (data: ModelsData) => void }): ReactElement {
  const w = useWriter()
  const rows = modelRows(data.policy, data.models)
  const save = (edits: PolicyEdits, said: string, target: string): void => {
    const problem = policyProblem(data.policy, edits)
    if (problem) return w.say('error', problem, target)
    void w.run(
      () => savePolicy(edits),
      (policy) => {
        onSaved({ ...data, policy })
        return said
      },
      (err) => failureWords(err, 'That could not be saved, so nothing changed. Try again.', POLICY_REFUSED),
      target,
    )
  }
  return (
    <>
      <Part title="Who does the work" sub="The first one does everything. The second one steps in when the first cannot.">
        <div>
          {rows.map((r, i) => {
            const options = [...r.main, ...r.more]
            const problem = problemOf(w.note, r.provider)
            return (
              <div key={r.provider} className="st-row mk-row" role="group" aria-label={r.name}>
                <span className="k-num k-t14 k-m mk-no">{i + 1}</span>
                <div className="k-gr">
                  <div className="k-t14 k-b5">{r.name}</div>
                  <div className="k-t13 k-m">{roleOf(r, rows, makers)}</div>
                  {problem && (
                    <div className="k-t13 k-bad" role="alert">
                      {problem}
                    </div>
                  )}
                </div>
                <Select
                  small
                  width={168}
                  label={`Model of ${r.name}`}
                  title={r.note || undefined}
                  options={options.length > 0 ? options.map((m) => ({ value: m.slug, label: m.label })) : [{ value: r.model, label: 'The app chooses' }]}
                  value={r.model}
                  disabled={w.busy || options.length === 0}
                  onChange={(m) => save({ model: { [r.provider]: m } }, `${r.name} works with ${options.find((o) => o.slug === m)?.label ?? m} from the next call on.`, r.provider)}
                />
                <span className="mk-first">
                  {r.rank !== 0 && r.enabled && (
                    <Button look="ghost" disabled={w.busy} aria-label={`Make ${r.name} first`} onClick={() => save({ first: r.provider }, `${r.name} does the work from the next call on.`, r.provider)}>
                      Make first
                    </Button>
                  )}
                </span>
                <Switch quiet label={`${r.name} is on`} checked={r.enabled} disabled={w.busy} onChange={(on) => save({ enabled: { [r.provider]: on } }, on ? `${r.name} is on.` : `${r.name} is off. It gets no new work.`, r.provider)} />
              </div>
            )
          })}
        </div>
      </Part>
      <Part title="In a new chat">
        <Setting label="How long it thinks before it answers" hint="Longer is slower and costs more. You can change it in each chat." error={problemOf(w.note, 'effort')}>
          <Seg small label="How long it thinks before it answers" options={EFFORT_WORDS} value={policyEffort(data.policy)} onChange={(effort) => save({ effort }, 'Saved. New chats begin with this.', 'effort')} />
        </Setting>
      </Part>
      <Said note={w.note} />
    </>
  )
}
