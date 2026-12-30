import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { draftFromText } from '../../api/recipeDraft'
import { LIMITS } from '../../api/recipes'
import type { RecipeForm } from '../../api/recipes'
import { Button } from '../../components/ui/Button'
import { Confirm } from '../../components/ui/Dialog'
import { Field } from '../../components/ui/controls'
import { Page } from '../../components/ui/Page'
import { UndoToast } from '../../components/ui/Toast'
import { listed } from '../reports/words'
import { StepRows } from './StepRows'
import { BLANK } from './keptWords'
import { NEVER, formProblems } from './words'
import type { FormProblems } from './words'

export interface EditorSays {
  crumb: { label: string; to: string }
  title: string
  h1: string
  sub: string
}

const NAMES = { title: 'Name', overview: 'What it is for', procedure: 'Steps, in order', needs: 'What it asks you for', specifications: 'The result must be like this', advice: 'Good to know', forbidden: 'Never do this' } as const
type Part = keyof typeof NAMES
const PARTS = Object.keys(NAMES) as Part[]
/** The fields that a pasted text filled, with its words, and the fields that already had yours. */
interface Sorted {
  n: number
  put: Partial<RecipeForm>
  stays: Part[]
  text: string
}

const same = (a: RecipeForm, b: RecipeForm): boolean => (Object.keys(a) as Array<keyof RecipeForm>).every((k) => a[k].trim() === b[k].trim())
const why = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.')

/** A recipe that is being written: a new one, a draft from a run, or a change to one of yours. `onKeep` keeps the words, and the text that is
 *  pasted and not sorted in (`pasted`), while you look at another page. */
export function RecipeEditor({ says, start, first, pasted, version, paste, onKeep, onSave, onLeave }: { says: EditorSays; start: RecipeForm; first: RecipeForm; pasted: string; version: number | null; paste: boolean; onKeep: (form: RecipeForm, text: string, changed: boolean) => void; onSave: (form: RecipeForm) => Promise<void>; onLeave: () => void }): ReactElement {
  const [form, setForm] = useState(start)
  const [text, setText] = useState(pasted)
  const [sorted, setSorted] = useState<Sorted | null>(null)
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState(false)
  const [wrong, setWrong] = useState<FormProblems>({})
  const [error, setError] = useState('')
  const body = useRef<HTMLDivElement>(null)
  const changed = !same(form, first) || text.trim() !== ''
  const now = useRef(form)
  now.current = form

  useEffect(() => onKeep(form, text, changed), [form, text, changed, onKeep])
  useEffect(() => {
    if (!changed) return
    const stay = (e: BeforeUnloadEvent): void => e.preventDefault()
    window.addEventListener('beforeunload', stay)
    return () => window.removeEventListener('beforeunload', stay)
  }, [changed])

  const put = (part: Partial<RecipeForm>): void => {
    setForm((f) => ({ ...f, ...part }))
    setWrong((w) => Object.fromEntries(Object.entries(w).filter(([k]) => !(k in part))))
  }
  const save = async (): Promise<void> => {
    const problems = formProblems(form)
    setWrong(problems)
    setError('')
    if (Object.keys(problems).length > 0) {
      requestAnimationFrame(() => body.current?.querySelector<HTMLElement>('[role="alert"]')?.closest('.k-field')?.querySelector<HTMLElement>('input, textarea')?.focus())
      return
    }
    setBusy(true)
    try {
      await onSave(form)
    } catch (err) {
      setError(why(err))
      setBusy(false)
    }
  }
  const sort = async (): Promise<void> => {
    setError('')
    try {
      const draft = await draftFromText(text)
      const given = PARTS.filter((k) => draft[k].trim())
      const stays = given.filter((k) => now.current[k].trim())
      if (stays.length === given.length) return setError(`Nothing was sorted in: your own words stand under ${listed(stays.map((k) => NAMES[k]))}.`)
      const filled = Object.fromEntries(given.filter((k) => !stays.includes(k)).map((k) => [k, draft[k]]))
      put(filled)
      setSorted((s) => ({ n: (s?.n ?? 0) + 1, put: filled, stays, text }))
      if (stays.length === 0) setText('')
    } catch (err) {
      setError(why(err))
    }
  }

  /** Takes out what the text filled in; what you wrote since stays. */
  const unsort = (s: Sorted): void => {
    setForm((f) => ({ ...f, ...Object.fromEntries(Object.entries(s.put).flatMap(([k, words]) => (f[k as Part] === words ? [[k, k === 'procedure' ? BLANK.procedure : '']] : []))) }))
    setText((t) => t || s.text)
    setSorted(null)
  }

  const area = (part: 'specifications' | 'advice' | 'forbidden' | 'needs', label: string, rows: number, hint?: string, ph = 'One on each line'): ReactElement => (
    <Field label={label} hint={hint} error={wrong[part]}>
      <textarea className="k-in rc-area" rows={rows} aria-label={label} aria-invalid={wrong[part] ? true : undefined} placeholder={ph} value={form[part]} onChange={(e) => put({ [part]: e.target.value })} />
    </Field>
  )
  return (
    <Page
      label={says.title}
      crumbs={[says.crumb]}
      title={says.title}
      h1={says.h1}
      sub={says.sub}
      actions={
        <>
          <Button look="ghost" onClick={() => (changed ? setAsked(true) : onLeave())}>
            Cancel
          </Button>
          <Button look="primary" disabled={busy} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      {error && (
        <p className="k-t14 k-bad" role="alert">
          {error}
        </p>
      )}
      {paste && (
        <div className="k-cd rc-paste">
          <div className="k-gr k-col">
            <span className="k-t14 k-b5">Do you have it written down?</span>
            <textarea className="k-in rc-area" rows={2} maxLength={LIMITS.markdown} aria-label="A text to make the recipe from" placeholder="Paste a text, a mail or a list. It is sorted into the fields that are still empty, and nothing is saved yet." value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <Button disabled={!text.trim()} onClick={() => void sort()}>
            Sort it in
          </Button>
        </div>
      )}
      <div className="rc-form" ref={body}>
        <div className="k-col">
          <Field label="Name" error={wrong.title}>
            <input className="k-in" aria-label="Name" aria-invalid={wrong.title ? true : undefined} maxLength={LIMITS.title} placeholder="Pay of the month" value={form.title} onChange={(e) => put({ title: e.target.value })} />
          </Field>
          <Field label="What it is for" error={wrong.overview}>
            <textarea className="k-in rc-area" rows={2} aria-label="What it is for" maxLength={LIMITS.overview} placeholder="One or two sentences" value={form.overview} onChange={(e) => put({ overview: e.target.value })} />
          </Field>
          <Field label="Steps, in order" error={wrong.procedure}>
            <StepRows steps={form.procedure.split('\n')} onChange={(steps) => put({ procedure: steps.join('\n') })} />
          </Field>
        </div>
        <div className="k-col">
          {area('needs', 'What it asks you for', 2, 'In the steps, $1 stands for the first answer and $2 for the second. Write $$ for a dollar sign.')}
          {area('specifications', 'The result must be like this', 3, 'The Reviewer checks every line.', 'One check on each line')}
          {area('advice', 'Good to know', 2)}
          {area('forbidden', 'Never do this', 2, NEVER)}
        </div>
      </div>
      {version !== null && (
        <div className="k-row rc-note">
          <span className="k-t14">What changed in this version?</span>
          <input className="k-in" aria-label="What changed in this version?" placeholder="You can leave this empty" maxLength={LIMITS.note} value={form.note} onChange={(e) => put({ note: e.target.value })} />
          <span className="k-t13 k-m">Version {version} stays under Earlier versions.</span>
        </div>
      )}
      {sorted && (
        <UndoToast
          key={sorted.n}
          text={sorted.stays.length ? `The text is sorted in. Your own words stay under ${listed(sorted.stays.map((k) => NAMES[k]))}, and the text stays above.` : 'The text is sorted into the fields.'}
          onUndo={() => unsort(sorted)}
          onGone={() => setSorted(null)}
        />
      )}
      {asked && <Confirm title="Leave without saving?" text="What you wrote here is not kept." yes="Leave" no="Keep writing" bad onYes={onLeave} onClose={() => setAsked(false)} />}
    </Page>
  )
}
