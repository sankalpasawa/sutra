import { useCallback, useRef } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Pagination } from '../../components/ui/Pagination'
import { libraryAddress } from '../../lib/routes'
import { isNewToday, originsOf } from '../../api/libraryItems'
import type { LibraryCounts, LibraryOrigin, LibraryTemplate, OriginFilter } from '../../api/libraryItems'
import { LibraryHow, LibrarySearch, Maker, useCommitSearch } from './LibraryBits'
import { TemplateDetail } from './TemplateDetail'
import { addressOf, entryOf, familyOf, libraryEntry, libraryParams, originFilterOf, queryOf } from './libraryParams'
import { useLibraryPager } from './useLibraryPager'

export const TEMPLATE_SIZES = [12, 24, 48] as const
const DEFAULT_SIZE = 24

const ORIGIN_BADGE: Record<LibraryOrigin, string> = {
  base: 'Built-in',
  starter: 'Built-in example',
  agent: 'Made by an agent',
}

const fieldsOf = (n: number): string => `${n.toLocaleString()} ${n === 1 ? 'field' : 'fields'}`

/** The line under a template's name, from what the server recorded (nothing invented): "14 fields · extends prd/overview@generic" with the id in
 *  monospace, and only the parts the record has. A generic is the base the others extend; a specialised template whose record says neither
 *  its fields nor its parent says only what it is. */
export function TemplateMeta({ t }: { t: LibraryTemplate }): ReactElement {
  if (t.kind === 'generic') return <>{`${t.fields !== null ? `${fieldsOf(t.fields)} · ` : ''}The base every ${t.type} template extends`}</>
  const parts: ReactElement[] = []
  if (t.fields !== null) parts.push(<span key="fields">{fieldsOf(t.fields)}</span>)
  if (t.extends) {
    parts.push(
      <span key="extends">
        extends <code>{t.extends}</code>
      </span>,
    )
  }
  if (t.business) parts.push(<span key="business">{`for ${t.business}`}</span>)
  if (parts.length === 0) return <>{`Extends the ${t.type} base`}</>
  return <>{parts.flatMap((p, i) => (i === 0 ? [p] : [' · ', p]))}</>
}

/** The words of a card's footer about use (D803): "used 4× · last 2026-12-01" (runs that used any version, the run that made each not counted), or
 *  "not used yet"; "new today" for one an agent wrote in the last day. Pure. */
export function usedWords(t: Pick<LibraryTemplate, 'usedRuns' | 'lastUsed' | 'madeBy' | 'mtime'>, now: number): string {
  const parts = [t.usedRuns > 0 ? `used ${t.usedRuns.toLocaleString()}×${t.lastUsed ? ` · last ${t.lastUsed}` : ''}` : 'not used yet']
  if (isNewToday(t, now)) parts.push('new today')
  return parts.join(' · ')
}

const versionsOf = (k: number): string => `${k.toLocaleString()} ${k === 1 ? 'version' : 'versions'}`

/** One template (all its versions) as one card: the whole card is the link to its page. */
function TemplateCard({ t, to }: { t: LibraryTemplate; to: string }): ReactElement {
  return (
    <Link className="card" to={to} aria-label={`${t.name}, ${t.type}, ${ORIGIN_BADGE[t.origin]}, ${versionsOf(t.versionCount)}, ${usedWords(t, Date.now())}`}>
      <div className="crow">
        <span className="pill pill-blue" title={t.type}>
          {t.type}
        </span>
        <span className="ver" title={`Latest is ${t.version}`}>
          {versionsOf(t.versionCount)}
        </span>
      </div>
      <div className="cname clamp-2" title={t.name}>
        {t.name}
      </div>
      <div className="cmeta clamp-3">
        <TemplateMeta t={t} />
      </div>
      <div className="foot-row card-foot">
        <span className={`origin-badge origin-${t.origin}`}>{ORIGIN_BADGE[t.origin]}</span>
        <Maker by={t.madeBy} />
        <span className="reuse" title={t.usedRuns > 0 ? `${t.usedRuns.toLocaleString()} ${t.usedRuns === 1 ? 'run' : 'runs'} used it; the run that made a version is not counted` : undefined}>
          {usedWords(t, Date.now())}
        </span>
      </div>
    </Link>
  )
}

const OPTIONS: ReadonlyArray<{ key: OriginFilter; label: string; count: (c: LibraryCounts) => number }> = [
  // a template with versions of two origins is one template: the server's own count of templates, when it sends one
  { key: 'all', label: 'All', count: (c) => c.all ?? c.base + c.starter + c.agent },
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

/** The Templates tab. An address that names a template (`?entry=prd-problem@2[&family=]`, from a card, a run or a step) shows that template's page
 *  (D803); any other shows the list. */
export function TemplatesTab(): ReactElement {
  const [params] = useSearchParams()
  const entry = entryOf(params)
  if (entry) {
    return (
      <div className="lib-tab">
        <div className="lib-scroll">
          <TemplateDetail entry={entry} family={familyOf(params)} />
        </div>
      </div>
    )
  }
  return <TemplatesGrid />
}

/** The list: the built-in templates and the ones agents made, one card per template (D803), 24 to a page from the server
 *  (`GET /api/vault/library?kind=template`). The search, the origin choice, the page and its size live in the address. Test-run (mock) and unproven
 *  templates are never listed, only counted in a note under the list. */
function TemplatesGrid(): ReactElement {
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

  const { list, items } = useLibraryPager('template', { origins: asked, q, defaultSize: DEFAULT_SIZE, sizes: TEMPLATE_SIZES })
  const heading = useRef<HTMLHeadingElement>(null)
  const page = items.page

  return (
    <div className="lib-tab">
      <LibrarySearch label="templates" value={q} onCommit={onSearch} />
      <div className="lib-filters">
        <OriginChoice value={filter} counts={page?.counts ?? null} onChange={(origin) => change({ origin }, false)} />
      </div>

      <div className="lib-scroll">
        <LibraryHow>
          Built-in templates ship with Sutra. A template an agent made is listed only when the library recorded which run made it.
        </LibraryHow>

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
              <TemplateCard
                key={t.id}
                t={t}
                to={libraryAddress(libraryParams({ ...addressOf(params), entry: libraryEntry(t.name, t.version.replace(/^v/, '')), family: t.family ?? undefined }))}
              />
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
