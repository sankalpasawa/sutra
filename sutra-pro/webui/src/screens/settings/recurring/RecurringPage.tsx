import '../../../styles/settings-recurring.css'
import { useCallback, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { fetchRecurringRuns, MAX_RECURRING, removeRecurring, runRecurringNow, setRecurringEnabled } from '../../../api/recurring'
import { failureWords } from '../../../api/settings'
import type { RecurringTask } from '../../../api/recurring'
import { Button, IconButton, LinkButton } from '../../../components/ui/Button'
import { Confirm, Dialog } from '../../../components/ui/Dialog'
import { Row, Table } from '../../../components/ui/lists'
import { Mark } from '../../../components/ui/Mark'
import { Menu } from '../../../components/ui/Menu'
import { Nothing } from '../../../components/ui/States'
import { useLiveData, useRecurring, useTeams, useWriter } from '../../../hooks/useSettings'
import { teamRoute } from '../../../lib/routes'
import { when } from '../../../lib/when'
import { headOf, Ready, Said } from '../pieces'
import { SettingsFrame } from '../SettingsFrame'
import { tellIndex } from '../useIndexCounts'
import { RecurringForm } from './RecurringForm'
import { oftenWords, recurringHead, runLine, taskWords } from './recurringWords'

const COLS = [
  { name: 'What', width: 'minmax(0,1fr)' },
  { name: 'Next time', width: 'minmax(0,220px)' },
  { name: '', width: '132px' },
]
const GONE = 'It is not there any more. The list is read again.'
const EARLIER = 20

function Earlier({ task, onClose }: { task: RecurringTask; onClose: () => void }): ReactElement {
  const load = useCallback(() => fetchRecurringRuns(task.id, EARLIER), [task.id])
  const { state, reload } = useLiveData(load, task.id)
  return (
    <Dialog title="Earlier runs" width={540} onClose={onClose}>
      <p className="k-t14 k-m k-wrap">{task.text}</p>
      <Ready state={state} what="the earlier runs" rows={3} onRetry={() => void reload()}>
        {(runs) =>
          runs.length === 0 ? (
            <p className="k-t14">It has not started yet.</p>
          ) : (
            <ul className="rc-runs" aria-label="Earlier runs">
              {runs.map((r) => (
                <li key={r.id}>
                  <span className="k-num k-m">{when(r.dueAt)}</span>
                  <span>{runLine(r)}</span>
                </li>
              ))}
            </ul>
          )
        }
      </Ready>
    </Dialog>
  )
}

/** Settings, Recurring work: what starts by itself, when the next time is and how the last one went. */
export function RecurringPage(): ReactElement {
  const res = useRecurring()
  const teams = useTeams()
  const w = useWriter()
  const [form, setForm] = useState<{ task?: RecurringTask } | null>(null)
  const [earlier, setEarlier] = useState<RecurringTask | null>(null)
  const [removing, setRemoving] = useState<RecurringTask | null>(null)
  const { state, reload, replace } = res
  const tasks = state.status === 'ready' ? state.data : null
  const teamRows = teams.state.status === 'ready' ? teams.state.data : []

  useEffect(() => {
    if (tasks) tellIndex({ recurring: tasks.length })
  }, [tasks])

  const act = async (op: () => Promise<unknown>, said: string, failed: string, refused: Partial<Record<number, string>> = {}): Promise<boolean> => {
    const ok = await w.run(
      op,
      () => said,
      (err) => failureWords(err, failed, { 404: GONE, ...refused }),
    )
    await reload()
    return ok
  }
  const runNow = (t: RecurringTask): void => {
    void act(() => runRecurringNow(t.id), `${t.teamName} has begun.`, 'It could not be started. Try again.', {
      409: 'The team is busy: it is at work or waits for you. Try again when it is free.',
      422: 'Its time could not be read. Change it, then try again.',
    })
  }
  const enable = (t: RecurringTask, on: boolean): void => {
    void act(() => setRecurringEnabled(t.id, on), on ? 'It starts by itself again.' : 'Paused. It does not start until you say so.', 'That could not be saved, so nothing changed. Try again.')
  }
  const remove = async (t: RecurringTask): Promise<void> => {
    if (await act(() => removeRecurring(t.id), 'Removed. Its project and files stay.', 'It could not be removed. Try again.')) setRemoving(null)
  }
  const full = tasks !== null && tasks.length >= MAX_RECURRING
  const noTeam = teams.state.status === 'ready' && teamRows.length === 0
  const why = full ? `${MAX_RECURRING} is the most. Remove one first.` : noTeam ? 'Make a project first: recurring work belongs to a team.' : undefined
  const row = (t: RecurringTask): ReactElement => {
    const { mark, next, last } = taskWords(t)
    return (
      <Row
        key={t.id}
        cells={[
          <span key="w" className="rc-what">
            <Mark state={mark} size={15} />
            <span className="k-col">
              <span className="k-b5 k-ell" title={t.text}>
                {t.text}
              </span>
              <span className="k-t13 k-m k-ell">
                <Link to={teamRoute(t.teamId)} className="k-lk">
                  {t.teamName}
                </Link>
                , {oftenWords(t.schedule, t.human)}
              </span>
            </span>
          </span>,
          <span key="n" className="k-col">
            <span>{next}</span>
            <span className="k-t13 k-m rc-last" title={last}>
              {last}
            </span>
          </span>,
          <span key="a" className="rc-acts">
            {mark === 'ask' ? (
              <LinkButton to={teamRoute(t.teamId)}>Look</LinkButton>
            ) : t.enabled ? (
              <Button disabled={w.busy} onClick={() => runNow(t)}>
                Run now
              </Button>
            ) : (
              <Button disabled={w.busy} onClick={() => enable(t, true)}>
                Go on
              </Button>
            )}
            <Menu
              label={`More for ${t.text}`}
              width={250}
              items={[
                { label: 'Change it', icon: 'pen', onPick: () => setForm({ task: t }) },
                ...(mark === 'ask' || !t.enabled ? [{ label: 'Run it now', icon: 'play' as const, onPick: () => runNow(t) }] : []),
                ...(t.enabled ? [{ label: 'Pause it', icon: 'pause' as const, onPick: () => enable(t, false) }] : []),
                { label: 'Earlier runs', icon: 'history', onPick: () => setEarlier(t) },
                '-',
                { label: 'Remove', icon: 'trash', bad: true, sub: 'Its project and files stay', onPick: () => setRemoving(t) },
              ]}
              trigger={(p) => <IconButton {...p} icon="more" label={`More for ${t.text}`} title="Change, pause, earlier runs, remove" />}
            />
          </span>,
        ]}
      />
    )
  }
  return (
    <SettingsFrame
      on="Recurring work"
      size="wide"
      {...headOf(state, 'Recurring work could not be read.', recurringHead)}
      actions={
        tasks !== null &&
        tasks.length > 0 && (
          <Button icon="plus" disabled={why !== undefined} title={why} onClick={() => setForm({})}>
            New
          </Button>
        )
      }
    >
      {w.note?.tone === 'error' && (
        <p className="k-t14 k-bad" role="alert">
          {w.note.text}
        </p>
      )}
      <Ready state={state} what="recurring work" onRetry={() => void reload()}>
        {(list) =>
          list.length === 0 ? (
            <Nothing left title="No work comes back yet" text={noTeam ? why : 'For example: every Monday at 08:00, one page about the bookings of the week.'}>
              {noTeam ? null : (
                <Button look="primary" icon="plus" onClick={() => setForm({})}>
                  New recurring work
                </Button>
              )}
            </Nothing>
          ) : (
            <>
              <div className="st-table rc-table">
                <Table label="Recurring work" cols={COLS}>
                  {list.map(row)}
                </Table>
              </div>
              <p className="k-t13 k-m">Work that has a problem three times one after the other stops and tells you.</p>
            </>
          )
        }
      </Ready>
      {form && (
        <RecurringForm
          task={form.task}
          teams={teamRows}
          onClose={() => setForm(null)}
          onDone={(made) => {
            const changed = form.task !== undefined
            setForm(null)
            if (tasks) replace(changed ? tasks.map((t) => (t.id === made.id ? made : t)) : [...tasks, made])
            w.say('ok', changed ? 'Saved. It holds from the next time on.' : 'Added. It starts by itself from now on.')
          }}
        />
      )}
      {earlier && <Earlier task={earlier} onClose={() => setEarlier(null)} />}
      {removing && <Confirm bad title="Remove this recurring work?" text={`“${removing.text}” does not start any more, and the list of its earlier runs goes. The project and its files stay.`} yes="Remove it" busy={w.busy} error={w.note?.tone === 'error' ? w.note.text : undefined} onYes={() => void remove(removing)} onClose={() => setRemoving(null)} />}
      <Said note={w.note} />
    </SettingsFrame>
  )
}
