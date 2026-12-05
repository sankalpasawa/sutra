import type { ChangeEvent, FormEvent, ReactElement, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/ui/Icon'
import {
  LIMITS,
  LIST_PARTS,
  createRecipe,
  formFromRecipe,
  importRecipe,
  normalizeBody,
  payloadFromForm,
  toLines,
  updateRecipe,
} from '../../api/recipes'
import type { RecipeForm } from '../../api/recipes'
import { failure } from './RecipeView'

/** A labelled field with an optional hint and a count against the server's limit. */
function Field({
  id,
  label,
  hint,
  count,
  children,
}: {
  id: string
  label: string
  hint?: ReactNode
  count?: { n: number; max: number; unit: string }
  children: ReactNode
}): ReactElement {
  const over = count ? count.n > count.max : false
  return (
    <div className="rcp-field">
      <div className="rcp-field-head">
        <label htmlFor={id}>{label}</label>
        {count && (
          <span className={`rcp-count${over ? ' over' : ''}`} aria-live={over ? 'polite' : undefined}>
            {count.n} of {count.max} {count.unit}
          </span>
        )}
      </div>
      {hint && (
        <p className="rcp-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {children}
    </div>
  )
}

const ROWS: Record<string, number> = { procedure: 7, specifications: 3, advice: 3, forbidden: 3 }

/** Write a new recipe, change one (a new version), or read an imported draft and save it. What
 *  the server refuses is shown in its own words and the form keeps what was typed. */
export function RecipeEditor({
  recipeId,
  heading,
  initial,
  draft,
  draftNote,
  nextVersion,
  onSaved,
  onCancel,
  onDirty,
}: {
  /** The recipe being changed; null for a new one. */
  recipeId: string | null
  heading: string
  initial: RecipeForm
  /** It came from a file, or from a finished project: nothing is saved yet. */
  draft: boolean
  /** The sentence for this kind of draft; the file wording when it is left out. */
  draftNote?: string
  nextVersion: number | null
  onSaved: (id: string) => void
  onCancel: () => void
  onDirty: (dirty: boolean) => void
}): ReactElement {
  const [form, setForm] = useState<RecipeForm>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const start = useRef(JSON.stringify(initial))
  const dirty = draft || JSON.stringify(form) !== start.current

  useEffect(() => {
    onDirty(dirty)
  }, [dirty, onDirty])

  const set =
    (key: keyof RecipeForm) =>
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
      const v = e.target.value
      setForm((prev) => ({ ...prev, [key]: v }))
    }

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (saving) return
    const payload = payloadFromForm(form)
    if (!payload.title) {
      setError('Give the recipe a name.')
      return
    }
    if (payload.body.procedure.length === 0) {
      setError('A recipe needs at least one step.')
      return
    }
    setSaving(true)
    setError('')
    ;(recipeId ? updateRecipe(recipeId, payload) : createRecipe(payload))
      .then((made) => onSaved(made.id))
      .catch((err: unknown) => {
        setError(failure(err))
        setSaving(false)
      })
  }

  const needLines = toLines(form.needs).length

  return (
    <form className="rcp-form" onSubmit={submit} aria-labelledby="rcp-form-title" noValidate>
      <h2 id="rcp-form-title" className="bric rcp-view-title">
        {heading}
      </h2>
      {draft && (
        <p className="rcp-note">
          {draftNote ??
            'This is a draft read from your file. Read it, change what you like, then save it. Nothing is saved yet.'}
        </p>
      )}
      {nextVersion !== null && (
        <p className="rcp-hint">
          Saving makes version {nextVersion}. The earlier versions stay, and you can go back to any of them.
        </p>
      )}

      <Field id="rcp-f-title" label="Name" count={{ n: form.title.trim().length, max: LIMITS.title, unit: 'characters' }}>
        <input id="rcp-f-title" value={form.title} onChange={set('title')} maxLength={LIMITS.title} required />
      </Field>

      <Field
        id="rcp-f-overview"
        label="What it is for"
        hint="One short paragraph."
        count={{ n: form.overview.trim().length, max: LIMITS.overview, unit: 'characters' }}
      >
        <textarea
          id="rcp-f-overview"
          value={form.overview}
          onChange={set('overview')}
          maxLength={LIMITS.overview}
          rows={3}
          aria-describedby="rcp-f-overview-hint"
        />
      </Field>

      {LIST_PARTS.map((p) => (
        <Field
          key={p.key}
          id={`rcp-f-${p.key}`}
          label={p.label}
          hint={p.key === 'procedure' ? 'One step per line. At least one.' : 'One per line.'}
          count={{ n: toLines(form[p.key]).length, max: LIMITS[p.key], unit: 'lines' }}
        >
          <textarea
            id={`rcp-f-${p.key}`}
            value={form[p.key]}
            onChange={set(p.key)}
            rows={ROWS[p.key]}
            required={p.key === 'procedure'}
            aria-describedby={`rcp-f-${p.key}-hint`}
          />
        </Field>
      ))}

      <Field
        id="rcp-f-needs"
        label="What it asks you for when you start"
        hint={
          <>
            One per line. In the other parts, <code>$1</code> stands for the first answer, <code>$2</code> for the
            second; write <code>$$</code> for a dollar sign.
          </>
        }
        count={{ n: needLines, max: LIMITS.needs, unit: 'things' }}
      >
        <textarea
          id="rcp-f-needs"
          value={form.needs}
          onChange={set('needs')}
          rows={2}
          aria-describedby="rcp-f-needs-hint"
        />
      </Field>

      <Field id="rcp-f-note" label={recipeId ? 'What changed (optional)' : 'A note for this version (optional)'}>
        <input id="rcp-f-note" value={form.note} onChange={set('note')} maxLength={LIMITS.note} />
      </Field>

      {error && (
        <p className="rcp-error" role="alert">
          {error}
        </p>
      )}
      <div className="rcp-actions">
        <button type="submit" className="btn primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Read a recipe file (Markdown: `# Title`, then `## Overview`, `## Procedure` ...) into a DRAFT:
 *  the server reads its shape and saves nothing (POST /api/recipes/import). */
export function RecipeImport({
  onDraft,
  onCancel,
}: {
  onDraft: (form: RecipeForm) => void
  onCancel: () => void
}): ReactElement {
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const pick = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0]
    e.target.value = '' // the same file can be picked again
    if (!file) return
    file
      .text()
      .then((t) => {
        if (t.length > LIMITS.markdown) {
          setError(`That file is too long for a recipe: the most is ${LIMITS.markdown.toLocaleString()} characters.`)
          return
        }
        setText(t)
        setFileName(file.name)
        setError('')
      })
      .catch(() => setError('That file could not be read.'))
  }

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (reading || !text.trim()) return
    setReading(true)
    setError('')
    importRecipe(text)
      .then((d) => onDraft(formFromRecipe(d.title, normalizeBody(d.body))))
      .catch((err: unknown) => {
        setError(failure(err))
        setReading(false)
      })
  }

  return (
    <form className="rcp-form" onSubmit={submit} aria-labelledby="rcp-import-title">
      <h2 id="rcp-import-title" className="bric rcp-view-title">
        Read a recipe file
      </h2>
      <p className="rcp-hint">
        A file made with “Save as a file”, or any Markdown file with a <code># Title</code> line and a{' '}
        <code>## Procedure</code> part. Sutra Pro shows it to you as a draft first: nothing is saved until you press Save.
      </p>
      <div className="rcp-file-row">
        <input
          ref={fileInput}
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          hidden
          tabIndex={-1}
          onChange={pick}
        />
        <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
          <Icon name="file" size={15} />
          Choose a file…
        </button>
        {fileName && <span className="rcp-file-name">{fileName}</span>}
      </div>
      <Field
        id="rcp-import-text"
        label="Or paste it here"
        count={{ n: text.length, max: LIMITS.markdown, unit: 'characters' }}
      >
        <textarea
          id="rcp-import-text"
          className="rcp-mono"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={LIMITS.markdown}
          rows={12}
          placeholder={'# My recipe\n\n## Overview\nWhat it is for.\n\n## Procedure\n1. The first step.'}
        />
      </Field>
      {error && (
        <p className="rcp-error" role="alert">
          {error}
        </p>
      )}
      <div className="rcp-actions">
        <button type="submit" className="btn primary" disabled={reading || !text.trim()}>
          {reading ? 'Reading…' : 'Read it'}
        </button>
        <button type="button" className="btn ghost" onClick={onCancel} disabled={reading}>
          Cancel
        </button>
      </div>
    </form>
  )
}
