import { useState } from 'react'
import type { ReactElement } from 'react'
import { ENGINE_REFUSED, engineBody, engineView, formProblems, lockedNote, saveEngineSettings } from '../../api/engineSettings'
import type { EngineForm, EngineRow, FormValue } from '../../api/engineSettings'
import { failureWords } from '../../api/settings'
import type { Team } from '../../api/settings'
import { useEngineSettings, useWriter } from '../../hooks/useSettings'
import type { Loaded } from '../../hooks/useSettings'
import { SandboxCard } from '../../components/sandbox/SandboxCard'
import { Group, LoadState, Switch, WriteLine } from './parts'

const SOURCE_TAG = { team: 'set for this team', all: 'set for all teams', default: '' } as const

/** Engine: how a run works — what it builds, its budget in dollars, its time limits and switches
 *  (GET/PUT /api/engine/settings[?dept=]). Every team, or one team's own layer. Changes apply to the next run. */
export function EngineGroup({ teams, dataDir }: { teams: Loaded<Team[]>; dataDir: string }): ReactElement {
  const [scope, setScope] = useState('')
  const res = useEngineSettings(scope)
  const w = useWriter()
  const [form, setForm] = useState<EngineForm>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const settings = res.state.status === 'ready' ? res.state.data : null
  const view = settings ? engineView(settings, form) : null
  const teamList = teams.status === 'ready' ? teams.data : []
  const changed = Object.keys(form).length > 0
  const locked = view ? view.locked.filter((l) => l.field !== 'sandbox') : [] // the Sandbox row is the live card above it (D571), not the stored setting

  const pickScope = (next: string): void => {
    setScope(next)
    setForm({})
    setErrors({})
  }
  const put = (field: string, value: FormValue): void => {
    setForm((f) => ({ ...f, [field]: value }))
    if (errors[field]) {
      setErrors((e) => {
        const next = { ...e }
        delete next[field]
        return next
      })
    }
  }
  const save = (): void => {
    if (!settings) return
    const problems = formProblems(settings, form)
    if (Object.keys(problems).length) {
      setErrors(problems)
      w.say('error', 'Some values cannot be read: see the marked fields.')
      return
    }
    const body = engineBody(settings, form)
    if (Object.keys(body.set).length === 0 && body.unset.length === 0) {
      setForm({})
      w.say('info', 'Nothing changed.')
      return
    }
    void w.run(
      () => saveEngineSettings(scope, body),
      (next) => {
        res.replace(next)
        setForm({})
        setErrors({})
        return 'Saved. Changes apply to the next run.'
      },
      (err) => failureWords(err, 'The engine settings could not be saved. Try again.', ENGINE_REFUSED),
    )
  }

  const control = (r: EngineRow): ReactElement => {
    const id = `sg-eng-${r.field}`
    if (r.kind === 'toggle' || r.kind === 'flag') {
      return <Switch checked={r.value === true} disabled={w.busy} label={r.value === true ? 'On' : 'Off'} ariaLabel={r.label} onChange={(on) => put(r.field, on)} />
    }
    if (r.kind === 'choice') {
      return (
        <select id={id} className="sg-select" value={String(r.value)} disabled={w.busy} onChange={(e) => put(r.field, e.target.value)}>
          {r.choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      )
    }
    const numeric = r.kind !== 'text'
    return (
      <input
        id={id}
        className={`sg-input ${numeric ? 'sg-num' : ''}`}
        type={numeric ? 'number' : 'text'}
        step={r.kind === 'int' || r.kind === 'nullint' ? 1 : 'any'}
        inputMode={numeric ? (r.kind === 'int' || r.kind === 'nullint' ? 'numeric' : 'decimal') : undefined}
        placeholder={r.kind === 'nullint' || r.kind === 'nullfloat' ? 'not set' : undefined}
        aria-invalid={errors[r.field] ? true : undefined}
        aria-describedby={errors[r.field] ? `${id}-err` : undefined}
        value={String(r.value)}
        disabled={w.busy}
        onChange={(e) => put(r.field, e.target.value)}
      />
    )
  }

  const field = (r: EngineRow): ReactElement => {
    const id = `sg-eng-${r.field}`
    const labelled = r.kind !== 'toggle' && r.kind !== 'flag'
    return (
      <div className="sg-field" key={r.field} data-field={r.field}>
        <div className="sg-field-text">
          {labelled ? (
            <label className="sg-field-name" htmlFor={id}>
              {r.label}
            </label>
          ) : (
            <span className="sg-field-name">{r.label}</span>
          )}
          {r.hint && <span className="sg-hint">{r.hint}</span>}
          {(SOURCE_TAG[r.source] || r.implied) && (
            <span className="sg-tags">
              {SOURCE_TAG[r.source] && <span className="sg-tag">{SOURCE_TAG[r.source]}</span>}
              {r.implied && <span className="sg-tag amber">on (implied by Reuse earlier work)</span>}
            </span>
          )}
          {errors[r.field] && (
            <span className="sg-err-text sg-hint" id={`${id}-err`} role="alert">
              {errors[r.field]}
            </span>
          )}
        </div>
        <div className="sg-field-ctl">{control(r)}</div>
      </div>
    )
  }

  return (
    <Group id="engine" title="Engine" lede="How a run works: what it builds, what it may spend, its time limits and its switches. Changes apply to the next run.">
      <div className="sg-row">
        <label className="sg-label" htmlFor="sg-eng-scope">
          Applies to
        </label>
        <select id="sg-eng-scope" className="sg-select" value={scope} disabled={w.busy} onChange={(e) => pickScope(e.target.value)}>
          <option value="">All teams</option>
          {teamList.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <span className="sg-hint">{scope ? 'These values are for this team only.' : 'These values are for every team.'}</span>
      </div>
      <LoadState state={res.state} what="the engine settings" onRetry={() => void res.reload()} />
      {view && (
        <>
          <div className="sg-fields">{view.rows.map(field)}</div>
          {view.groups.map((g) => (
            <div key={g.id}>
              <h3 className="sg-sub">{g.title}</h3>
              <p className="sg-lede">{g.note}</p>
              <div className="sg-fields">{g.rows.map(field)}</div>
            </div>
          ))}
          {/* while there are unsaved changes the Save row stays in view at the bottom of the pane */}
          <div className={`sg-row sg-gap ${changed ? 'sg-sticky-acts' : ''}`}>
            <button type="button" className="btn primary sg-btn" disabled={w.busy || !changed} onClick={save}>
              Save
            </button>
            {changed && (
              <button
                type="button"
                className="btn ghost sg-btn"
                disabled={w.busy}
                onClick={() => {
                  setForm({})
                  setErrors({})
                }}
              >
                Undo changes
              </button>
            )}
            <WriteLine note={w.note} />
          </div>
          <h3 className="sg-sub">Sandbox</h3>
          <p className="sg-lede">Where real runs, test reruns and package installs are fenced in. This is what is true now, not what is set.</p>
          <SandboxCard />
          {locked.length > 0 && (
            <>
              <h3 className="sg-sub">Locked</h3>
              <p className="sg-lede">
                These are never changed from a page: live email and its recipients, the Chrome path, the builder tools and their sandbox, and the
                test switches. {lockedNote(dataDir)}
              </p>
              <dl className="set-kv sg-locked">
                {locked.map((l) => (
                  <div key={l.field}>
                    <dt>{l.label}</dt>
                    <dd>{l.shown}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </>
      )}
    </Group>
  )
}
