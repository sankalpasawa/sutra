import { useState } from 'react'
import type { ReactElement } from 'react'
import { LIVE } from '../../api/config'
import { Pill } from '../../components/ui/Pill'
import {
  DEFAULT_DRAFT,
  EVERY,
  MAX_REC_TEXT,
  MAX_RECURRING,
  WEEKDAYS,
  createRecurring,
  failureWords,
  fetchRecurringRuns,
  mapRun,
  nextWords,
  removeRecurring,
  runRecurringNow,
  runWords,
  scheduleBody,
  setRecurringEnabled,
} from '../../api/settings'
import type { Every, RecurringDraft, RecurringRun, RecurringTask, Team } from '../../api/settings'
import { mockRuns } from '../../data/settingsMock'
import { useRecurring, useWriter } from '../../hooks/useSettings'
import type { Loaded } from '../../hooks/useSettings'
import { Group, LoadState, WriteLine } from './parts'

type History = RecurringRun[] | 'loading' | 'failed'

const NOT_FOUND = 'That schedule or its team was not found. It may have been removed.'

/** Recurring work: a team's standing task on a schedule (GET/POST /api/recurring, PUT/DELETE /api/recurring/{id},
 *  POST /{id}/run, GET /{id}/runs). At each due time the team gets an ordinary task with these words. */
export function RecurringGroup({ teams }: { teams: Loaded<Team[]> }): ReactElement {
  const res = useRecurring()
  const w = useWriter()
  const list = res.state.status === 'ready' ? res.state.data : null
  const [open, setOpen] = useState<Record<string, History>>({})
  const [confirm, setConfirm] = useState('')
  const [draft, setDraft] = useState<RecurringDraft>(DEFAULT_DRAFT)
  const teamList = teams.status === 'ready' ? teams.data : []
  const edit = (patch: Partial<RecurringDraft>): void => setDraft((d) => ({ ...d, ...patch }))

  const replaceRow = (row: RecurringTask): void => {
    if (list) res.replace(list.map((r) => (r.id === row.id ? row : r)))
  }

  const toggle = (r: RecurringTask): void => {
    void w.run(
      () => setRecurringEnabled(r.id, !r.enabled),
      (row) => {
        replaceRow(row)
        return row.enabled ? 'Switched on. Its next time counts from now.' : 'Paused.'
      },
      (err) => failureWords(err, 'That did not work. Try again.', { 404: NOT_FOUND }),
      r.id,
    )
  }
  const runNow = (r: RecurringTask): void => {
    void w.run(
      () => runRecurringNow(r.id),
      (run) => {
        void res.reload()
        return run.result === 'held' ? 'Queued: a limit keeps it from starting for now.' : 'Started. The team has the task now.'
      },
      (err) =>
        failureWords(err, 'It could not start. Try again.', {
          409: 'The team is busy: it is still working or waiting for you. Try again when it is free.',
          404: NOT_FOUND,
          422: 'Its schedule could not be read. Remove it and add it again.',
        }),
      r.id,
    )
  }
  const remove = (r: RecurringTask): void => {
    void w.run(
      () => removeRecurring(r.id),
      () => {
        if (list) res.replace(list.filter((x) => x.id !== r.id))
        setConfirm('')
        return 'Removed. The tasks it made stay.'
      },
      (err) => failureWords(err, 'It could not be removed. Try again.', { 404: NOT_FOUND }),
    )
  }
  const history = (r: RecurringTask): void => {
    if (open[r.id]) {
      setOpen((o) => {
        const next = { ...o }
        delete next[r.id]
        return next
      })
      return
    }
    if (!LIVE) {
      setOpen((o) => ({ ...o, [r.id]: mockRuns.map(mapRun) }))
      return
    }
    setOpen((o) => ({ ...o, [r.id]: 'loading' }))
    fetchRecurringRuns(r.id)
      .then((runs) => setOpen((o) => (o[r.id] ? { ...o, [r.id]: runs } : o)))
      .catch(() => setOpen((o) => (o[r.id] ? { ...o, [r.id]: 'failed' } : o)))
  }
  const add = (): void => {
    const made = scheduleBody(draft)
    if (!made.ok || !made.body) {
      w.say('error', made.error, 'add')
      return
    }
    if (list && list.length >= MAX_RECURRING) {
      w.say('error', `${MAX_RECURRING} schedules is the most; remove one first.`, 'add')
      return
    }
    const body = made.body
    void w.run(
      () => createRecurring(body),
      (row) => {
        res.replace([...(list ?? []), row])
        setDraft({ ...DEFAULT_DRAFT, teamId: draft.teamId })
        return 'Added.'
      },
      (err) =>
        failureWords(err, 'The standing task could not be added. Try again.', {
          404: 'That team was not found, or it is no longer active.',
          422: `That standing task was refused. Check the words and the schedule; ${MAX_RECURRING} schedules is the most.`,
        }),
      'add',
    )
  }

  const row = (r: RecurringTask): ReactElement => {
    const runs = open[r.id]
    return (
      <li className="sg-card sg-rec" key={r.id} data-enabled={r.enabled}>
        <div className="sg-rec-hd">
          <span className="sg-rec-team">{r.teamName}</span>
          <Pill tone={r.enabled ? 'done' : 'waiting'}>{r.enabled ? 'On' : 'Paused'}</Pill>
          <span className="sg-rec-when">{r.human}</span>
          {r.enabled && r.nextDueAt && <span className="sg-rec-next">Next: {nextWords(r.nextDueAt)}</span>}
        </div>
        <p className="sg-rec-text">{r.text}</p>
        {!r.enabled && r.pausedReason && <p className="sg-hint sg-warn-text">{r.pausedReason}</p>}
        <p className="sg-hint">{r.lastRun ? `Last: ${runWords(r.lastRun)}.` : 'Has not run yet.'}</p>
        {r.neverFiredOnSchedule && (
          <p className="sg-hint">It has not fired on its own yet: a run you started by hand does not prove the schedule works.</p>
        )}
        <div className="sg-row">
          <button type="button" className="btn ghost sg-btn" disabled={w.busy} onClick={() => runNow(r)}>
            Run now
          </button>
          <button type="button" className="btn ghost sg-btn" disabled={w.busy} onClick={() => toggle(r)}>
            {r.enabled ? 'Pause' : 'Switch on'}
          </button>
          <button type="button" className="btn ghost sg-btn" aria-expanded={Boolean(runs)} onClick={() => history(r)}>
            {runs ? 'Hide history' : 'History'}
          </button>
          {confirm === r.id ? (
            <span className="sg-confirm">
              Remove it?{' '}
              <button type="button" className="btn ghost sg-btn sg-danger" disabled={w.busy} onClick={() => remove(r)}>
                Yes, remove
              </button>{' '}
              <button type="button" className="btn ghost sg-btn" onClick={() => setConfirm('')}>
                No
              </button>
            </span>
          ) : (
            <button type="button" className="btn ghost sg-btn" onClick={() => setConfirm(r.id)}>
              Remove
            </button>
          )}
          <WriteLine note={w.note} target={r.id} />
        </div>
        {runs === 'loading' && <p className="sg-hint">Reading its history…</p>}
        {runs === 'failed' && <p className="sg-hint sg-err-text">Its history could not be read right now.</p>}
        {Array.isArray(runs) &&
          (runs.length ? (
            <ol className="sg-runs">
              {runs.map((run) => (
                <li key={run.id} data-result={run.result}>
                  {runWords(run)}
                </li>
              ))}
            </ol>
          ) : (
            <p className="sg-hint">No run yet.</p>
          ))}
      </li>
    )
  }

  return (
    <Group
      id="recurring"
      title="Recurring work"
      lede="A team’s standing task. At each due time the team gets an ordinary task with these words, at most once an hour, in your local time. If the app was closed or the machine asleep, ONE catch-up run starts when Sutra Pro opens, never one per missed time. A team that is still working, or waiting for you, skips that time and the history says why. A schedule that ends with a problem three times in a row pauses itself."
    >
      <LoadState state={res.state} what="the standing tasks" onRetry={() => void res.reload()} />
      {list && (list.length ? <ul className="sg-recs">{list.map(row)}</ul> : <p className="set-empty">Nothing is scheduled yet.</p>)}
      <WriteLine note={w.note} />

      {list && (
        <>
          <h3 className="sg-sub">New standing task</h3>
          {teams.status === 'loading' && <p className="set-empty">Reading the teams…</p>}
          {teams.status === 'error' && <p className="set-empty sg-err-text">The teams could not be read right now, so a standing task cannot be added.</p>}
          {teams.status === 'ready' && teamList.length === 0 && (
            <p className="set-empty">No team yet. A standing task belongs to a team, and your Agent Org has none so far.</p>
          )}
          {teamList.length > 0 && (
            <div className="sg-card sg-recform">
              <div className="sg-row">
                <label className="sg-label" htmlFor="sg-rec-team">
                  Team
                </label>
                <select id="sg-rec-team" className="sg-select" value={draft.teamId} onChange={(e) => edit({ teamId: e.target.value })}>
                  <option value="">Choose a team</option>
                  {teamList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <label className="sg-label" htmlFor="sg-rec-every">
                  How often
                </label>
                <select id="sg-rec-every" className="sg-select" value={draft.every} onChange={(e) => edit({ every: e.target.value as Every })}>
                  {EVERY.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                {draft.every === 'week' && (
                  <>
                    <label className="sg-label" htmlFor="sg-rec-day">
                      On
                    </label>
                    <select id="sg-rec-day" className="sg-select" value={draft.weekday} onChange={(e) => edit({ weekday: e.target.value })}>
                      {WEEKDAYS.map((name, i) => (
                        <option key={name} value={String(i)}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {draft.every === 'hour' ? (
                  <>
                    <label className="sg-label" htmlFor="sg-rec-minute">
                      Minute past the hour
                    </label>
                    <input
                      id="sg-rec-minute"
                      className="sg-input sg-num"
                      type="number"
                      min={0}
                      max={59}
                      step={1}
                      inputMode="numeric"
                      value={draft.minute}
                      onChange={(e) => edit({ minute: e.target.value })}
                    />
                  </>
                ) : (
                  <>
                    <label className="sg-label" htmlFor="sg-rec-time">
                      At (your local time)
                    </label>
                    <input id="sg-rec-time" className="sg-input" type="time" value={draft.time} onChange={(e) => edit({ time: e.target.value })} />
                  </>
                )}
              </div>
              <label className="sg-label" htmlFor="sg-rec-text">
                What the team does each time
              </label>
              <textarea
                id="sg-rec-text"
                className="sg-textarea"
                rows={3}
                maxLength={MAX_REC_TEXT}
                placeholder="Write the pipeline summary for the week"
                value={draft.text}
                onChange={(e) => edit({ text: e.target.value })}
              />
              <div className="sg-row">
                <button type="button" className="btn primary sg-btn" disabled={w.busy} onClick={add}>
                  Add
                </button>
                <WriteLine note={w.note} target="add" />
              </div>
            </div>
          )}
        </>
      )}
    </Group>
  )
}
