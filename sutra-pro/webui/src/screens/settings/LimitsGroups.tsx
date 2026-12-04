import { useState } from 'react'
import type { ReactElement } from 'react'
import { ProgressBar } from '../../components/ui/ProgressBar'
import {
  continueGuard,
  failureWords,
  guardWords,
  noticesBody,
  parseLimit,
  quietNow,
  saveAttentionPrefs,
  saveGuard,
  saveMonthlyLimit,
} from '../../api/settings'
import type { AttentionBody } from '../../api/settings'
import { useAttentionPrefs, useLimits, useWriter } from '../../hooks/useSettings'
import { Group, LoadState, Switch, WriteLine } from './parts'

const SPEND_NOTE =
  'A guard for the time you are away: when the month’s spending reaches the limit, new tasks wait and a task already running finishes. ' +
  'The dollars are an estimate at Claude’s list price and count known dollars only. Codex calls carry no dollar figure, so on a subscription your real limit is your plan’s quota.'
const GUARD_NOTE =
  'Plan windows are the 5-hour and weekly limits your Claude and Codex plans report. Sutra Pro warns from 70%. When this switch is on, new team runs wait ' +
  'from 80% and one Continue lets them proceed until that window resets. A run already going is never stopped. With no figure yet, nothing waits.'

/** Limits: the monthly spending limit and the plan-window guard (GET/PUT /api/limits, POST /api/limits/continue). Both
 *  only decide whether a queued task may start; a run already going is never touched. */
export function LimitsGroup(): ReactElement {
  const res = useLimits()
  const w = useWriter()
  const data = res.state.status === 'ready' ? res.state.data : null
  const [typed, setTyped] = useState<string | null>(null) // null: the field shows the stored limit
  const shown = typed ?? (data?.spend.limit ? String(data.spend.limit) : '')

  const saveLimit = (raw: string): void => {
    const parsed = parseLimit(raw)
    if (!parsed.ok) {
      w.say('error', parsed.error, 'limit')
      return
    }
    void w.run(
      () => saveMonthlyLimit(parsed.value),
      (s) => {
        res.replace(s)
        setTyped(null)
        return parsed.value === null ? 'Saved. There is no monthly limit.' : 'Saved.'
      },
      (err) => failureWords(err, 'The limit could not be saved. Try again.', { 422: 'That limit was refused. Write a dollar amount up to $100,000.' }),
      'limit',
    )
  }
  const switchGuard = (on: boolean): void => {
    void w.run(
      () => saveGuard(on),
      (s) => {
        res.replace(s)
        return on ? 'Saved. New team runs wait while a plan window is at 80% or more.' : 'Saved. The guard is off, so nothing waits for a plan window.'
      },
      (err) => failureWords(err, 'The guard could not be changed. Try again.'),
      'guard',
    )
  }
  const proceed = (): void => {
    void w.run(
      continueGuard,
      (s) => {
        res.replace(s)
        return 'Continuing: work proceeds until that window resets.'
      },
      (err) => failureWords(err, 'Continue did not go through. Try again.'),
      'guard',
    )
  }

  const spend = data?.spend
  const pct = spend?.pct != null ? Math.round(spend.pct * 100) : 0
  return (
    <Group id="limits" title="Limits">
      <LoadState state={res.state} what="the limits" onRetry={() => void res.reload()} />
      {data && spend && (
        <>
          <h3 className="sg-sub sg-sub-first">Monthly spending limit</h3>
          <p className="sg-lede">{SPEND_NOTE}</p>
          <div className="sg-row">
            <label className="sg-label" htmlFor="sg-limit">
              Limit in dollars
            </label>
            <input
              id="sg-limit"
              className="sg-input sg-num"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="no limit"
              value={shown}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  saveLimit(shown)
                }
              }}
            />
            <button type="button" className="btn primary sg-btn" disabled={w.busy} onClick={() => saveLimit(shown)}>
              Save limit
            </button>
            {spend.limit !== null && (
              <button type="button" className="btn ghost sg-btn" disabled={w.busy} onClick={() => saveLimit('')}>
                No limit
              </button>
            )}
            <WriteLine note={w.note} target="limit" />
          </div>
          <p className="sg-hint">Empty means no limit.</p>
          {spend.limit !== null && (
            <div className="sg-spend">
              <p className={`sg-level ${spend.level}`}>{spend.line}</p>
              <div className={`sg-meter ${spend.level}`}>
                <ProgressBar done={Math.min(100, Math.max(0, pct))} total={100} label={`${pct}% of the limit${spend.month ? ` · ${spend.month}` : ''}`} />
              </div>
            </div>
          )}
          {spend.unpricedCalls > 0 && (
            <p className="sg-hint">
              {spend.unpricedCalls} call{spend.unpricedCalls === 1 ? '' : 's'} this month had no dollar figure and{' '}
              {spend.unpricedCalls === 1 ? 'is' : 'are'} not counted.
            </p>
          )}

          <h3 className="sg-sub">Plan-window guard</h3>
          <p className="sg-lede">{GUARD_NOTE}</p>
          <Switch
            checked={data.guard.enabled}
            disabled={w.busy}
            label="Hold new team runs when a plan window is at 80% or more"
            onChange={switchGuard}
          />
          <p className={`sg-level ${data.guard.holding ? 'over' : data.guard.level === 'warn' || data.guard.level === 'hold' ? 'warn' : ''}`}>
            {guardWords(data.guard)}
          </p>
          <div className="sg-row">
            {data.guard.holding && (
              <button type="button" className="btn primary sg-btn" disabled={w.busy} onClick={proceed}>
                Continue
              </button>
            )}
            <WriteLine note={w.note} target="guard" />
          </div>
        </>
      )}
    </Group>
  )
}

const minutesNow = (d: Date = new Date()): number => d.getHours() * 60 + d.getMinutes()

/** Notifications: quiet hours and the hourly cap on finished-work notices (GET/PUT /api/ops/attention). */
export function NoticesGroup(): ReactElement {
  const res = useAttentionPrefs()
  const w = useWriter()
  const data = res.state.status === 'ready' ? res.state.data : null
  const [form, setForm] = useState<{ start: string; end: string; nudges: string } | null>(null) // null: the stored values
  const shown = form ?? {
    start: data?.quietHours?.start ?? '',
    end: data?.quietHours?.end ?? '',
    nudges: data ? String(data.nudgesPerHour) : '',
  }
  const edit = (patch: Partial<typeof shown>): void => setForm({ ...shown, ...patch })

  const send = (body: AttentionBody, said: string): void => {
    void w.run(
      () => saveAttentionPrefs(body),
      (p) => {
        res.replace(p)
        setForm(null)
        return said
      },
      (err) => failureWords(err, 'The notification settings could not be saved. Try again.', { 422: 'That was refused: quiet hours need two different times like 21:00, and the cap is a whole number.' }),
    )
  }
  const save = (): void => {
    const made = noticesBody(shown, data?.maxNudges ?? 10)
    if (!made.ok || !made.body) {
      w.say('error', made.error)
      return
    }
    send(made.body, 'Saved.')
  }

  // the page's own clock decides "Quiet right now." (the server's quiet_now is as old as the last read)
  const quiet = data ? quietNow(data.quietHours, minutesNow()) : false
  return (
    <Group
      id="notices"
      title="Notifications"
      lede="When Sutra Pro raises a desktop notice, these decide when: none during quiet hours, and at most this many finished-work notices an hour. A question, an approval and a problem are never capped; the counts in the app stay either way."
    >
      <LoadState state={res.state} what="the notification settings" onRetry={() => void res.reload()} />
      {data && (
        <>
          <div className="sg-row" role="group" aria-labelledby="sg-quiet-l">
            <span className="sg-label" id="sg-quiet-l">
              Quiet hours (your local time)
            </span>
            <label className="sg-inline">
              From{' '}
              <input className="sg-input" type="time" value={shown.start} onChange={(e) => edit({ start: e.target.value })} aria-label="Quiet from" />
            </label>
            <label className="sg-inline">
              to <input className="sg-input" type="time" value={shown.end} onChange={(e) => edit({ end: e.target.value })} aria-label="Quiet until" />
            </label>
          </div>
          <p className="sg-hint">{quiet ? 'Quiet right now.' : 'Leave both empty for no quiet hours. Wraps midnight when the end is earlier.'}</p>
          <div className="sg-row sg-gap">
            <label className="sg-label" htmlFor="sg-nudges">
              Finished-work notices per hour
            </label>
            <input
              id="sg-nudges"
              className="sg-input sg-num"
              type="number"
              min={0}
              max={data.maxNudges}
              step={1}
              inputMode="numeric"
              value={shown.nudges}
              onChange={(e) => edit({ nudges: e.target.value })}
            />
            <span className="sg-hint">0 means never unasked; the most is {data.maxNudges}.</span>
          </div>
          <div className="sg-row sg-gap">
            <button type="button" className="btn primary sg-btn" disabled={w.busy} onClick={save}>
              Save
            </button>
            {data.quietHours && (
              <button type="button" className="btn ghost sg-btn" disabled={w.busy} onClick={() => send({ quiet_hours: null }, 'Saved. There are no quiet hours.')}>
                No quiet hours
              </button>
            )}
            <WriteLine note={w.note} />
          </div>
        </>
      )}
    </Group>
  )
}
