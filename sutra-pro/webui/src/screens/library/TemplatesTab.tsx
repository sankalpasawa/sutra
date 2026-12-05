import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Disclosure } from '../../components/ui/Disclosure'
import { Pagination } from '../../components/ui/Pagination'
import { usePagedList } from '../../hooks/usePagedList'
import { useLibraryItems } from '../../hooks/useLibraryItems'
import { originsOf } from '../../api/libraryItems'
import type { LibraryCounts, LibraryOrigin, LibraryTemplate, OriginFilter } from '../../api/libraryItems'
import { LibrarySearch, Maker, useCommitSearch } from './LibraryBits'
import { addressOf, libraryParams, originFilterOf, queryOf } from './libraryParams'

export const TEMPLATE_SIZES = [12, 24, 48] as const
const DEFAULT_SIZE = 24

const ORIGIN_BADGE: Record<LibraryOrigin, string> = {
  base: 'Built-in',
  starter: 'Built-in example',
  agent: 'Made by an agent',
}

/** The line under a template's name, from what the server recorded (nothing invented). */
function metaOf(t: LibraryTemplate): string {
  if (t.kind === 'generic') return `The base every ${t.type} template extends`
  return t.business ? `Extends the ${t.type} base, for ${t.business}` : `Extends the ${t.type} base`
}

function TemplateCard({ t }: { t: LibraryTemplate }): ReactElement {
  return (
    <article className="lib-card">
      <div className="crow">
        <span className="pill pill-blue" title={t.type}>
          {t.type}
        </span>
        <span className="ver">{t.version}</span>
      </div>
      <div className="cname clamp-2" title={t.name}>
        {t.name}
      </div>
      <div className="cmeta clamp-3">{metaOf(t)}</div>
      <div className="foot-row">
        <span className={`origin-badge origin-${t.origin}`}>{ORIGIN_BADGE[t.origin]}</span>
        <Maker by={t.madeBy} />
      </div>
    </article>
  )
}

const OPTIONS: ReadonlyArray<{ key: OriginFilter; label: string; count: (c: LibraryCounts) => number }> = [
  { key: 'all', label: 'All', count: (c) => c.base + c.starter + c.agent },
  { key: 'builtin', label: 'Built-in', count: (c) => c.base + c.starter },
  { key: 'agent', label: 'Made by agents', count: (c) => c.agent },
]

function OriginChoice({
  value,
  counts,
  onChange,
}: {
  value: OriginFilter
  counts: LibraryCounts | null
  onChange: (next: OriginFilter) => void
}): ReactElement {
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = OPTIONS.findIndex((o) => o.key === value)
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % OPTIONS.length : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i + OPTIONS.length - 1) % OPTIONS.length : -1
    if (to < 0) return
    e.preventDefault()
    onChange(OPTIONS[to].key)
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[to]?.focus()
  }
  return (
    <div className="lib-seg" role="radiogroup" aria-label="Which templates" onKeyDown={onKey}>
      {OPTIONS.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          tabIndex={value === o.key ? 0 : -1}
          className={value === o.key ? 'on' : ''}
          onClick={() => onChange(o.key)}
        >
          {counts ? `${o.label} (${o.count(counts).toLocaleString()})` : o.label}
        </button>
      ))}
    </div>
  )
}

const hiddenNote = (n: number, one: string, many: string): string => (n === 1 ? one : many.replace('{n}', n.toLocaleString()))

/** The Templates tab: the built-in templates and the ones agents made, 24 to a page from the server (`GET /api/vault/library?kind=template`).
 *  The search, the origin choice, the page and its size live in the address. Test-run (mock) and unproven templates are never listed,
 *  only counted in a note under the list. */
export function TemplatesTab(): ReactElement {
  const [params, setParams] = useSearchParams()
  const q = queryOf(params)
  const filter = originFilterOf(params)
  const asked = originsOf(filter)

  const change = useCallback(
    (next: { q?: string; origin?: OriginFilter }, replace: boolean): void => {
      setParams(libraryParams({ ...addressOf(params), ...next }), { replace })
    },
    [params, setParams],
  )
  const onSearch = useCommitSearch()

  // The pager needs the total before the page is asked for, and the page answers with it: the last answer's total is the pager's.
  const [total, setTotal] = useState<number | null>(null)
  const list = usePagedList({ total, defaultSize: DEFAULT_SIZE, sizes: TEMPLATE_SIZES, mode: 'url' })
  const heading = useRef<HTMLHeadingElement>(null)
  const items = useLibraryItems({ kind: 'template', origins: asked, q, offset: list.offset, limit: list.limit })
  const page = items.page
  useEffect(() => setTotal(page ? page.total : null), [page])

  return (
    <div className="lib-tab">
      <LibrarySearch label="templates" value={q} onCommit={onSearch} />
      <div className="lib-filters">
        <OriginChoice value={filter} counts={page?.counts ?? null} onChange={(origin) => change({ origin }, false)} />
      </div>

      <div className="lib-scroll">
        <Disclosure title="How the library works">
          <ul className="lib-how">
            <li>
              <b>Reuse.</b> A job needs a shape. If a template in the library fits, the agent takes it as it is.
            </li>
            <li>
              <b>Extend.</b> Close but not exact? It copies the nearest one and adds only what is missing; the original stays as it was.
            </li>
            <li>
              <b>Create.</b> Nothing fits? It writes a new one from the base and saves it.
            </li>
            <li>Built-in templates ship with Sutra. A template an agent made is listed only when the library recorded which run made it.</li>
          </ul>
        </Disclosure>

        <div className="grouphd">
          <h2 className="bric" tabIndex={-1} ref={heading}>
            Templates
          </h2>
          <span className="desc">the shape an artifact takes: fields, sections, rules</span>
        </div>

        {items.status === 'loading' && (
          <div className="lib-state" role="status">
            Loading templates…
          </div>
        )}
        {items.status === 'error' && (
          <div className="lib-state" role="alert">
            <p>The library could not load right now.</p>
            <button type="button" className="btn" onClick={items.reload}>
              Try again
            </button>
          </div>
        )}
        {items.status === 'ready' && page && page.total === 0 && (
          <div className="lib-state">
            {q
              ? `No templates match “${q}”. Try a shorter word, or clear the search.`
              : 'No templates yet. Built-in templates ship with Sutra; the ones your agents make appear here.'}
          </div>
        )}
        {items.status === 'ready' && page && page.items.length > 0 && (
          <div className="grid grid-tpl">
            {page.items.map((t) => (
              <TemplateCard key={t.id} t={t} />
            ))}
          </div>
        )}

        {page && page.counts.hiddenMock > 0 && (
          <p className="lib-note">
            {hiddenNote(page.counts.hiddenMock, '1 template made by a test run is not shown.', '{n} templates made by test runs are not shown.')}
          </p>
        )}
        {page && page.counts.unverified > 0 && (
          <p className="lib-note">
            {hiddenNote(page.counts.unverified, '1 template with no recorded maker is not shown.', '{n} templates with no recorded maker are not shown.')}
          </p>
        )}
      </div>

      <div className="lib-pager">
        <Pagination list={list} label="Templates" headingRef={heading} busy={items.busy && items.status === 'ready'} />
      </div>
    </div>
  )
}
