import { useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { changeRecurring, createRecurring, DEFAULT_DRAFT, EVERY, MAX_REC_TEXT, MAX_RECURRING, scheduleBody } from '../../../api/recurring'
import { failureWords } from '../../../api/settings'
import type { RecurringDraft, RecurringTask, Team } from '../../../api/recurring'
import { Button } from '../../../components/ui/Button'
import { Field, Select } from '../../../components/ui/controls'
import { Dialog } from '../../../components/ui/Dialog'
import { useKept } from '../../../lib/keptRequest'
import { dateWords, dayOfMonth, draftOf, firstTime, WEEK } from './recurringWords'

const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: dayOfMonth(i + 1) }))
const NEW = '+new' // no id of a team has a plus

/** The window that makes a recurring task, or changes one: what, for which team, how often, and the first time it will start. What is written stays
 *  when the window closes or New project opens, until it is saved or Cancel is pressed. */
export function RecurringForm({ task, teams, onDone, onClose }: { task?: RecurringTask; teams: Team[]; onDone: (task: RecurringTask) => void; onClose: () => void }): ReactElement {
  const navigate = useNavigate()
  const [kept, keep] = useKept<RecurringDraft | null>('settings', `recurring.${task?.id ?? 'new'}`, null)
  const draft = kept ?? (task ? draftOf(task) : { ...DEFAULT_DRAFT, teamId: teams[0]?.id ?? '' })
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const change = (part: Partial<RecurringDraft>): void => {
    setProblem('')
    keep({ ...draft, ...part })
  }
  // the words may still be empty while the time is chosen, so the time is read with words of its own
  const first = firstTime(scheduleBody({ ...draft, teamId: draft.teamId || 'x', text: 'x' }).body?.schedule ?? null)
  const save = async (): Promise<void> => {
    const { ok, body, error } = scheduleBody(draft)
    if (!ok || !body) return setProblem(error)
    setBusy(true)
    try {
      const made = task ? await changeRecurring(task.id, body) : await createRecurring(body)
      keep(null)
      onDone(made)
    } catch (err) {
      setBusy(false)
      setProblem(
        failureWords(err, 'It could not be saved. Try again.', {
          404: task ? 'It is not there any more. Close this window and look at the list.' : 'That team was not found. Choose another one.',
          422: `It was refused. Look at the words and the time; ${MAX_RECURRING} of them is the most.`,
        }),
      )
    }
  }
  return (
    <Dialog
      title={task ? 'Change recurring work' : 'New recurring work'}
      width={540}
      onClose={onClose}
      foot={
        <>
          <span className="k-t13 k-m k-gr">{first ? `${task ? 'Next' : 'First'} time: ${dateWords(first)}` : ''}</span>
          <Button
            look="ghost"
            onClick={() => {
              keep(null)
              onClose()
            }}
          >
            Cancel
          </Button>
          <Button look="primary" disabled={busy} onClick={() => void save()}>
            {task ? 'Save' : 'Add it'}
          </Button>
        </>
      }
    >
      <div className="rc-form">
        <Field label="What the team does each time">
          <textarea className="k-in" rows={3} maxLength={MAX_REC_TEXT} aria-label="What the team does each time" placeholder="Look at the bookings of the week and write one page about them." value={draft.text} onChange={(e) => change({ text: e.target.value })} />
        </Field>
        <Field label="Team" hint={task ? 'The team stays. Work for another team is a new one.' : undefined}>
          <Select label="Team" disabled={task !== undefined} options={task ? [{ value: task.teamId, label: task.teamName }] : [...teams.map((t) => ({ value: t.id, label: t.name })), { value: NEW, label: 'A new project' }]} value={draft.teamId} onChange={(teamId) => (teamId === NEW ? navigate('/new') : change({ teamId }))} />
        </Field>
        <div className="rc-when">
          <Field label="How often">
            <Select label="How often" options={EVERY.map(([value, label]) => ({ value, label }))} value={draft.every} onChange={(every) => change({ every })} />
          </Field>
          {draft.every === 'week' && (
            <Field label="On">
              <Select label="On" options={WEEK.map((label, i) => ({ value: String(i), label }))} value={draft.weekday} onChange={(weekday) => change({ weekday })} />
            </Field>
          )}
          {draft.every === 'month' && (
            <Field label="On" hint={Number(draft.day) > 28 ? 'In a shorter month, on its last day.' : undefined}>
              <Select label="On" options={DAYS} value={draft.day} onChange={(day) => change({ day })} />
            </Field>
          )}
          {draft.every === 'hour' ? (
            <Field label="Minutes past the hour">
              <input className="k-in" type="number" min={0} max={59} aria-label="Minutes past the hour" value={draft.minute} onChange={(e) => change({ minute: e.target.value })} />
            </Field>
          ) : (
            <Field label="At">
              <input className="k-in" type="time" aria-label="At" value={draft.time} onChange={(e) => change({ time: e.target.value })} />
            </Field>
          )}
        </div>
        {problem && (
          <p className="k-t13 k-bad" role="alert">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  )
}
