import '../styles/work.css'
import type { FormEvent, KeyboardEvent, ReactElement, ReactNode } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Pagination } from '../components/ui/Pagination'
import { Pill } from '../components/ui/Pill'
import type { PillTone } from '../components/ui/Pill'
import { useWork } from '../hooks/useWork'
import type { SummaryState, WorkView } from '../hooks/useWork'
import { normalizeTag, statusOptions, tagProblem, tagsFromText, TAGS_PER_ITEM, whenLabel } from '../api/work'
import type { WorkItem, WorkTag, WorkTone } from '../api/work'

const PILL: Record<Exclude<WorkTone, 'failed'>, PillTone> = {
  working: 'working',
  waiting: 'waiting',
  done: 'done',
  partial: 'amber',
  idle: 'neutral',
}

/** The server's status words on the shared pill; a failure gets the red the pill has no tone for. */
function StatusPill({ item }: { item: WorkItem }): ReactElement {
  if (item.tone === 'failed') {
    return (
      <span className="pill work-pill-failed">
        <span className="pill-dot" />
        {item.statusWord}
      </span>
    )
  }
  return (
    <Pill tone={PILL[item.tone]} dot>
      {item.statusWord}
    </Pill>
  )
}

/** A calm full-width state: loading is drawn apart, this is for empty, off and failed. */
function Calm({
  badge,
  muted = false,
  title,
  children,
  action,
}: {
  badge: string
  muted?: boolean
  title: string
  children: ReactNode
  action?: { label: string; onClick: () => void }
}): ReactElement {
  return (
    <div className="att-empty work-calm">
      <div className={`att-empty-badge${muted ? ' work-badge-muted' : ''}`}>{badge}</div>
      <h2 className="bric">{title}</h2>
      <p>{children}</p>
      {action && (
        <button type="button" className="work-btn primary" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  )
}

/** Edit one item's tags: chips you can remove, a box that adds a tag on Enter or a comma, and the tags already in use
 *  one click away. The server decides at the end; its refusal is shown here. */
function TagEditor({
  item,
  vocabulary,
  onSave,
  onClose,
}: {
  item: WorkItem
  vocabulary: WorkTag[]
  onSave: (typed: string[]) => Promise<string | null>
  onClose: () => void
}): ReactElement {
  const [draft, setDraft] = useState<string[]>(item.tags)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const hintId = useId()

  const has = (list: string[], t: string): boolean => list.some((d) => normalizeTag(d) === normalizeTag(t))

  /** `draft` plus `typed`, or null (with the reason shown) when one breaks a rule. */
  const merged = (typed: string[]): string[] | null => {
    const next = [...draft]
    for (const t of typed) {
      const problem = tagProblem(normalizeTag(t))
      if (problem) {
        setError(problem)
        return null
      }
      if (!has(next, t)) next.push(t)
    }
    if (next.length > TAGS_PER_ITEM) {
      setError(`An item can have at most ${TAGS_PER_ITEM} tags.`)
      return null
    }
    return next
  }

  const add = (typed: string[]): void => {
    const next = merged(typed)
    if (!next) return
    setDraft(next)
    setText('')
    setError('')
  }

  const remove = (t: string): void => {
    setDraft((d) => d.filter((x) => normalizeTag(x) !== normalizeTag(t)))
    setError('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if ((e.key === 'Enter' || e.key === ',') && text.trim()) {
      e.preventDefault()
      add(tagsFromText(text))
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'Backspace' && !text && draft.length > 0) {
      remove(draft[draft.length - 1])
    }
  }

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const all = merged(tagsFromText(text)) // a tag still in the box is saved too
    if (!all) return
    setSaving(true)
    setError('')
    const problem = await onSave(all)
    if (problem) {
      setError(problem)
      setSaving(false)
      return
    }
    onClose()
  }

  const suggestions = vocabulary.filter((v) => !has(draft, v.tag)).slice(0, 12)

  return (
    <form className="work-edit" onSubmit={submit} aria-label={`Tags for ${item.title}`}>
      <div className="work-edit-box">
        {draft.map((t) => (
          <span className="work-tag" key={normalizeTag(t)}>
            {normalizeTag(t)}
            <button type="button" className="work-tag-x" aria-label={`Remove ${normalizeTag(t)}`} onClick={() => remove(t)}>
              <Icon name="close" size={10} />
            </button>
          </span>
        ))}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={draft.length > 0 ? 'Add another' : 'Add a tag'}
          aria-label="Add a tag"
          aria-describedby={hintId}
          maxLength={300}
          autoFocus
        />
      </div>
      {suggestions.length > 0 && (
        <div className="work-suggest" role="group" aria-label="Tags already in use">
          <span className="work-suggest-l">In use</span>
          {suggestions.map((v) => (
            <button type="button" className="work-chip" key={v.tag} aria-label={`Add ${v.tag}`} onClick={() => add([v.tag])}>
              + {v.tag}
            </button>
          ))}
        </div>
      )}
      <p className="work-hint" id={hintId}>
        Press Enter or a comma after each tag. A tag is up to 30 letters, digits, spaces, dashes or underscores; an item
        can have {TAGS_PER_ITEM}.
      </p>
      {error && (
        <p className="work-error" role="alert">
          {error}
        </p>
      )}
      <div className="work-edit-actions">
        <button type="submit" className="work-btn primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save tags'}
        </button>
        <button type="button" className="work-btn" onClick={onClose} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** "How did it go?": the server's sentences, then each step with only the facts it reported. */
function SummaryPanel({ id, state, onRetry }: { id: string; state: SummaryState | undefined; onRetry: () => void }): ReactElement {
  if (!state || state.status === 'loading') {
    return (
      <div className="work-sum" id={id} role="status">
        <p className="work-sum-wait">Working it out…</p>
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="work-sum" id={id}>
        <p role="alert">{state.message}</p>
        {state.retry && (
          <div>
            <button type="button" className="work-btn" onClick={onRetry}>
              Try again
            </button>
          </div>
        )}
      </div>
    )
  }
  const s = state.summary
  return (
    <div className="work-sum" id={id}>
      <h3 className="bric">How did it go?</h3>
      {s.lines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
      {s.steps.length > 0 && (
        <ul className="work-steps" aria-label="Steps">
          {s.steps.map((st, i) => (
            <li key={i}>
              <b>{st.name}</b>
              {st.stateWord && <span className="work-step-state">{st.stateWord}</span>}
              {st.facts.length > 0 && <span className="work-step-facts">{st.facts.join(' · ')}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function WorkRow({
  item,
  vocabulary,
  activeTag,
  summary,
  onTag,
  onSaveTags,
  onSummary,
}: {
  item: WorkItem
  vocabulary: WorkTag[]
  activeTag: string
  summary: SummaryState | undefined
  onTag: (tag: string) => void
  onSaveTags: (item: WorkItem, typed: string[]) => Promise<string | null>
  onSummary: (projectId: string) => void
}): ReactElement {
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  const sumId = useId()
  const when = whenLabel(item.createdAt)
  const started = item.createdAt ? new Date(item.createdAt) : null

  // closing the editor gives the keyboard back to the button that opened it
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus()
    wasEditing.current = editing
  }, [editing])

  const toggleSummary = (): void => {
    if (!open) onSummary(item.id)
    setOpen(!open)
  }

  return (
    <li className={`work-item t-${item.tone}`}>
      <div className="work-row">
        <span className={`work-kind ${item.kind}`}>{item.kindLabel}</span>
        <div className="work-main">
          {item.route ? (
            <Link className="work-title" to={item.route}>
              {item.title}
            </Link>
          ) : (
            <span className="work-title">{item.title}</span>
          )}
          {(item.team || when) && (
            <div className="work-meta">
              {item.team && <span className="work-team">{item.team}</span>}
              {when && started && (
                <time dateTime={item.createdAt} title={started.toLocaleString()}>
                  {when}
                </time>
              )}
            </div>
          )}
        </div>
        <StatusPill item={item} />
      </div>

      {editing ? (
        <TagEditor
          item={item}
          vocabulary={vocabulary}
          onSave={(typed) => onSaveTags(item, typed)}
          onClose={() => setEditing(false)}
        />
      ) : (
        <div className="work-foot">
          {item.tags.map((t) => (
            <button
              type="button"
              className="work-tag work-tag-btn"
              key={t}
              aria-pressed={activeTag === t}
              title={activeTag === t ? 'Show all work again' : `Show only work tagged ${t}`}
              onClick={() => onTag(t)}
            >
              {t}
            </button>
          ))}
          <button type="button" className="work-btn" ref={editButton} onClick={() => setEditing(true)}>
            {item.tags.length > 0 ? 'Change tags' : 'Add tags'}
          </button>
          {item.kind === 'project' && item.ended && (
            <button type="button" className="work-btn" aria-expanded={open} aria-controls={sumId} onClick={toggleSummary}>
              {open ? 'Hide how it went' : 'How did it go?'}
            </button>
          )}
        </div>
      )}

      {open && <SummaryPanel id={sumId} state={summary} onRetry={() => onSummary(item.id)} />}
    </li>
  )
}

/** What the Work screen draws for a given state of the list (WorkScreen feeds it useWork). */
export function WorkScreenView({ view }: { view: WorkView }): ReactElement {
  const navigate = useNavigate()
  const { load, items, filter, filtered, vocabulary } = view
  const total = view.pager.total
  const heading = useRef<HTMLSpanElement>(null)
  const fresh = load === 'ready' && items.length === 0 && !filtered
  const finding = load === 'ready' && !fresh
  const options = statusOptions(filter.status)
  // a tag in use as the filter stays on the bar even when no item carries it any more, so it can be turned off
  const chips: WorkTag[] =
    filter.tag && !vocabulary.some((v) => v.tag === filter.tag) ? [...vocabulary, { tag: filter.tag, count: 0 }] : vocabulary

  return (
    <div className="work">
      <div className="topbar work-top">
        <div>
          <h1 className="bric">Work</h1>
          <div className="sub">
            Everything Sutra Pro did for you, newest first. Find something by its words, by a tag you gave it, or by how
            it ended.
          </div>
        </div>
        {finding && (
          <div className="lib-search work-search">
            <Icon name="search" size={16} />
            <input
              type="search"
              value={view.query}
              onChange={(e) => view.setQuery(e.target.value)}
              placeholder="Find work by words"
              aria-label="Find work by words"
              maxLength={200}
            />
          </div>
        )}
      </div>

      <div className="work-scroll">
        {load === 'loading' && (
          <div className="att-loading" aria-busy="true" aria-label="Loading your work">
            <div className="att-skel" />
            <div className="att-skel" />
            <div className="att-skel" />
          </div>
        )}

        {load === 'off' && (
          <Calm badge="Switched off" muted title="The work list is switched off">
            This copy of Sutra Pro was started without the work list (the SUTRA_WORK_V1 setting), so there is nothing to
            show here.
          </Calm>
        )}

        {load === 'error' && (
          <Calm badge="Not loaded" muted title="The work list could not load" action={{ label: 'Try again', onClick: view.reload }}>
            Sutra Pro did not answer just now. Nothing is lost: your work is still there.
          </Calm>
        )}

        {fresh && (
          <Calm badge="Nothing yet" title="No work yet" action={{ label: 'Start a project', onClick: () => navigate('/new') }}>
            Everything Sutra Pro does for you, each task and each project, shows up here, newest first. You can tag it,
            find it again by its words, and ask a finished project how it went.
          </Calm>
        )}

        {finding && (
          <>
            <div className="work-filters">
              <div className="work-select">
                <select
                  value={filter.status}
                  onChange={(e) => view.setStatus(e.target.value)}
                  // the menu is closed until it is used: its counts are read when it takes focus or is pressed (not on every page load)
                  onFocus={view.readStateCounts}
                  onMouseDown={view.readStateCounts}
                  aria-label="Show work by state"
                >
                  <option value="">Any state</option>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.value in view.stateCounts ? `${o.label} (${view.stateCounts[o.value].toLocaleString('en-US')})` : o.label}
                    </option>
                  ))}
                </select>
                <Icon name="chevron" size={14} />
              </div>
              {chips.length > 0 && (
                <div className="work-chips" role="group" aria-label="Show work by tag">
                  {chips.map((t) => (
                    <button
                      type="button"
                      className="work-chip"
                      key={t.tag}
                      aria-pressed={filter.tag === t.tag}
                      onClick={() => view.toggleTag(t.tag)}
                    >
                      {t.tag}
                      <span className="n">{t.count}</span>
                    </button>
                  ))}
                </div>
              )}
              {filtered && (
                <button type="button" className="work-clear" onClick={view.clearFilters}>
                  Clear filters
                </button>
              )}
            </div>

            <div className="work-listhd">
              {total !== null && total > 0 && (
                <span tabIndex={-1} ref={heading}>
                  {total.toLocaleString()} {total === 1 ? 'item' : 'items'}
                </span>
              )}
              <span className="work-live" role="status">
                {view.refreshing ? 'Updating…' : view.notice}
              </span>
            </div>

            {items.length === 0 ? (
              <div className="work-noresults">
                Nothing matches. Try fewer words, another state or another tag.
                <button type="button" className="work-clear" onClick={view.clearFilters}>
                  Clear filters
                </button>
              </div>
            ) : (
              <ul className="work-list" aria-label="Your work" aria-busy={view.refreshing}>
                {items.map((item) => (
                  <WorkRow
                    key={item.key}
                    item={item}
                    vocabulary={vocabulary}
                    activeTag={filter.tag}
                    summary={view.summaries[item.id]}
                    onTag={view.toggleTag}
                    onSaveTags={view.saveTags}
                    onSummary={view.loadSummary}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      {finding && (
        <div className="work-pager">
          <Pagination list={view.pager} label="Work" busy={view.refreshing} headingRef={heading} />
        </div>
      )}
    </div>
  )
}

/** Work: everything Sutra Pro did, in one list (route /work). Search by words, filter by tag and state, edit an item's
 *  tags, open a project, and ask a finished project how it went. Live from /api/work (SUTRA_WORK_V1); a fresh install
 *  shows a calm empty state, a server without the switch says so. */
export function WorkScreen(): ReactElement {
  return <WorkScreenView view={useWork()} />
}
