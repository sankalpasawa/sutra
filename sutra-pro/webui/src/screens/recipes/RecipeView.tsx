import type { FormEvent, ReactElement } from 'react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { Pill } from '../../components/ui/Pill'
import {
  LIMITS,
  LIST_PARTS,
  UNREACHABLE,
  archiveRecipe,
  copyRecipe,
  dateTime,
  exportUrl,
  newClientId,
  revertRecipe,
  shortDate,
  splitBlanks,
  startRecipe,
} from '../../api/recipes'
import type { RecipeDetail, RecipeNeed, RecipeStartAnswer } from '../../api/recipes'

/** What to show for a refused or failed write: the server's own sentence when it gave one. */
export function failure(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  return UNREACHABLE
}

/** A line of a recipe with its blanks drawn as chips: `$1` stands for the first thing it asks for. */
export function BlankLine({ text, needs = [] }: { text: string; needs?: readonly RecipeNeed[] }): ReactElement {
  return (
    <>
      {splitBlanks(text).map((p, i) =>
        p.kind === 'text' ? (
          <span key={i}>{p.text}</span>
        ) : (
          <span key={i} className="rcp-blank" title={needs[p.n - 1]?.label || `Answer ${p.n}`}>
            ${p.n}
          </span>
        ),
      )}
    </>
  )
}

/** The Start form: one field per thing the recipe asks for. Its client id is made when the form
 *  opens, so pressing Start twice sends one request (the server answers `duplicate`). */
function StartForm({
  recipe,
  onSent,
  onCancel,
}: {
  recipe: RecipeDetail
  onSent: (answer: RecipeStartAnswer) => void
  onCancel: () => void
}): ReactElement {
  const needs = recipe.body.needs
  const [values, setValues] = useState<string[]>(() => needs.map(() => ''))
  const [clientId] = useState(newClientId)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (sending) return
    const blanks = values.map((v) => v.trim())
    if (blanks.some((b) => !b)) {
      setError('Answer each one before you start.')
      return
    }
    setSending(true)
    setError('')
    startRecipe(recipe.id, blanks, clientId)
      .then(onSent)
      .catch((err: unknown) => {
        setError(failure(err))
        setSending(false)
      })
  }

  return (
    <form className="rcp-start" onSubmit={submit} aria-label={`Start ${recipe.title}`}>
      <h3 className="rcp-start-h">Start “{recipe.title}”</h3>
      {needs.length > 0 ? (
        needs.map((n, i) => (
          <div className="rcp-field" key={i}>
            <label htmlFor={`rcp-blank-${i}`}>
              <span className="rcp-blank">${i + 1}</span> {n.label}
            </label>
            <input
              id={`rcp-blank-${i}`}
              value={values[i] ?? ''}
              maxLength={LIMITS.blank}
              required
              autoFocus={i === 0}
              onChange={(e) => {
                const v = e.target.value
                setValues((prev) => prev.map((x, j) => (j === i ? v : x)))
              }}
            />
          </div>
        ))
      ) : (
        <p className="rcp-hint">This recipe asks you for nothing.</p>
      )}
      <p className="rcp-hint">
        Starting writes a request in plain words and sends it to Sutra Pro, which plans it and asks you what it needs
        to, like any request.
      </p>
      <p className="rcp-hint">
        What a recipe says, “Never do these” included, is told to Sutra Pro as words. It is not a lock: the access you
        gave Sutra Pro to your folder is the lock.
      </p>
      {error && (
        <p className="rcp-error" role="alert">
          {error}
        </p>
      )}
      <div className="rcp-actions">
        <button type="submit" className="btn primary" disabled={sending}>
          {sending ? 'Starting…' : 'Start'}
        </button>
        <button type="button" className="btn ghost" onClick={onCancel} disabled={sending}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** One recipe, read: its parts, what it asks for, its versions, and what the owner can do with
 *  it. A starter can only be started, copied or saved as a file. */
export function RecipeView({
  recipe,
  onEdit,
  onOpen,
  onChanged,
  onClose,
}: {
  recipe: RecipeDetail
  onEdit: () => void
  /** Show a recipe (a new copy), or one of this recipe's versions (`null`: the one in use). */
  onOpen: (id: string, version: number | null) => void
  /** Something was written: read the list and this recipe again. */
  onChanged: () => void
  onClose: () => void
}): ReactElement {
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [sent, setSent] = useState<RecipeStartAnswer | null>(null)
  const own = recipe.kind === 'own'
  const needs = recipe.body.needs
  const old = recipe.readingOld

  const run = (what: string, act: () => Promise<void>): void => {
    if (busy) return
    setBusy(what)
    setError('')
    act()
      .catch((err: unknown) => setError(failure(err)))
      .finally(() => setBusy(null))
  }

  const copy = (): void =>
    run('copy', async () => {
      const made = await copyRecipe(recipe.id)
      onChanged()
      onOpen(made.id, null)
    })
  const archive = (): void =>
    run('archive', async () => {
      await archiveRecipe(recipe.id, !recipe.archived)
      onChanged()
    })
  const revert = (version: number): void =>
    run(`revert-${version}`, async () => {
      await revertRecipe(recipe.id, version)
      onChanged()
      onOpen(recipe.id, null)
    })

  const meta = !own
    ? 'Ships with Sutra Pro. Make a copy to change it.'
    : old
      ? `Version ${recipe.shownVersion} of ${recipe.currentVersion}`
      : `Version ${recipe.currentVersion}${recipe.updatedAt ? ` · changed ${shortDate(recipe.updatedAt)}` : ''}`

  return (
    <article className="rcp-view" aria-labelledby="rcp-view-title">
      <header className="rcp-view-head">
        <div className="rcp-view-top">
          <div className="rcp-view-tags">
            <Pill tone={own ? 'blue' : 'neutral'}>{own ? 'Recipe' : 'Starter'}</Pill>
            {recipe.archived && <Pill tone="amber">Put away</Pill>}
            <span className="rcp-view-meta">{meta}</span>
          </div>
          <button type="button" className="iconbtn rcp-close" aria-label="Close this recipe" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <h2 id="rcp-view-title" className="bric rcp-view-title">
          {recipe.title}
        </h2>
        {recipe.body.overview && (
          <p className="rcp-overview">
            <BlankLine text={recipe.body.overview} needs={needs} />
          </p>
        )}
      </header>

      {old ? (
        <div className="rcp-banner" role="status">
          <span>
            You are reading version {recipe.shownVersion}. Version {recipe.currentVersion} is the one in use: Start uses
            it.
          </span>
          <span className="rcp-banner-acts">
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              onClick={() => revert(recipe.shownVersion)}
            >
              {busy === `revert-${recipe.shownVersion}` ? 'Going back…' : 'Go back to this version'}
            </button>
            <button type="button" className="btn ghost" onClick={() => onOpen(recipe.id, null)}>
              Show the one in use
            </button>
          </span>
        </div>
      ) : (
        <div className="rcp-actions">
          {!recipe.archived && !starting && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setStarting(true)
                setSent(null)
                setError('')
              }}
            >
              <Icon name="send" size={15} />
              Start
            </button>
          )}
          {own && (
            <button type="button" className="btn" onClick={onEdit} disabled={busy !== null}>
              Change
            </button>
          )}
          <button type="button" className="btn" onClick={copy} disabled={busy !== null}>
            {busy === 'copy' ? 'Copying…' : own ? 'Make a copy' : 'Make a copy to change'}
          </button>
          <a className="btn" href={exportUrl(recipe.id)} download>
            Save as a file
          </a>
          {own && (
            <button type="button" className="btn ghost" onClick={archive} disabled={busy !== null}>
              {busy === 'archive' ? 'One moment…' : recipe.archived ? 'Bring back' : 'Put away'}
            </button>
          )}
        </div>
      )}

      {recipe.archived && !old && (
        <p className="rcp-hint">It is put away: bring it back to start it again.</p>
      )}

      {error && (
        <p className="rcp-error" role="alert">
          {error}
        </p>
      )}

      {starting && !old && (
        <StartForm
          recipe={recipe}
          onCancel={() => setStarting(false)}
          onSent={(answer) => {
            setStarting(false)
            setSent(answer)
          }}
        />
      )}

      {sent && (
        <div className="rcp-sent" role="status">
          <p>
            {sent.duplicate
              ? 'That was already sent.'
              : 'Sent to Sutra Pro. It plans this like any request: the work shows in your sidebar once it is planned, and anything it needs from you shows in Attention.'}
            {!sent.duplicate && sent.turn === 'queued' && ' It waits its turn behind the request already running.'}
          </p>
          <button type="button" className="btn ghost" onClick={() => navigate('/attention')}>
            Open Attention
          </button>
        </div>
      )}

      <div className="rcp-parts">
        {LIST_PARTS.map((p) => {
          const items = recipe.body[p.key]
          if (items.length === 0) return null
          const List = p.ordered ? 'ol' : 'ul'
          return (
            <section key={p.key} className={`rcp-part rcp-part-${p.key}`}>
              <h3>{p.label}</h3>
              <List>
                {items.map((line, i) => (
                  <li key={i}>
                    <BlankLine text={line} needs={needs} />
                  </li>
                ))}
              </List>
            </section>
          )
        })}
        {needs.length > 0 && (
          <section className="rcp-part rcp-part-needs">
            <h3>It asks you for</h3>
            <ul className="rcp-needs">
              {needs.map((n, i) => (
                <li key={i}>
                  <span className="rcp-blank">${i + 1}</span>
                  <span>{n.label}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {own && recipe.versions.length > 1 && (
        <section className="rcp-part rcp-versions" aria-label="Versions">
          <h3>Versions</h3>
          <p className="rcp-hint">
            Every change is kept. Going back makes a new version with the old words, so going back can be undone too.
          </p>
          <ul>
            {recipe.versions.map((v) => {
              const shown = v.version === recipe.shownVersion
              return (
                <li key={v.version} className={shown ? 'shown' : undefined}>
                  <span className="rcp-v-n">Version {v.version}</span>
                  <span className="rcp-v-note">{v.note}</span>
                  <span className="rcp-v-date">{dateTime(v.createdAt)}</span>
                  <span className="rcp-v-acts">
                    {v.inUse && <Pill tone="done">In use</Pill>}
                    {shown && old && <Pill tone="amber">Reading</Pill>}
                    {!shown && (
                      <button
                        type="button"
                        className="btn ghost rcp-sm"
                        onClick={() => onOpen(recipe.id, v.inUse ? null : v.version)}
                      >
                        Read
                      </button>
                    )}
                    {!v.inUse && (
                      <button
                        type="button"
                        className="btn rcp-sm"
                        disabled={busy !== null}
                        onClick={() => revert(v.version)}
                        aria-label={`Go back to version ${v.version}`}
                      >
                        {busy === `revert-${v.version}` ? 'Going back…' : 'Go back to this'}
                      </button>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </article>
  )
}
