import type { ReactElement, ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import type { TeamTab } from '../../lib/routes'
import type { DocRow } from '../../api/teamResult'
import { DigestTab } from './DigestTab'
import { DocTab } from './DocTab'
import { FilesTab } from './FilesTab'
import { MapTab } from './MapTab'
import { ResultTab } from './ResultTab'
import { docTabKey, documentRows, useRunDocs } from './useRunDocs'

/** The centre's tabs, in the order the team page shows them. The Page tab is there only for a team that builds a page (`hasPage`). */
export const CENTER_TABS: ReadonlyArray<{ key: TeamTab; label: string }> = [
  { key: 'page', label: 'Page' },
  { key: 'result', label: 'Result' },
  { key: 'files', label: 'Files' },
  { key: 'how', label: 'How it was made' },
  { key: 'map', label: 'Map' },
]

/** The tab a page opens on when its address names none (or an unknown one): how it was made, which a run has from its first minute. */
export const DEFAULT_TAB: TeamTab = 'how'

const DOC_TAB = /^doc-[A-Za-z0-9_.-]{1,40}$/

/** The fixed tabs a team has: all of them, the Page tab only when it builds a page. */
export const tabsOf = (hasPage: boolean): ReadonlyArray<{ key: TeamTab; label: string }> => CENTER_TABS.filter((t) => hasPage || t.key !== 'page')

/** The tab a `?tab=` value names: one of the fixed tabs (`?tab=page` on a team that builds no page is no tab at all), the Digest, a document's
 *  tab (`doc-prd`; whether the run has that document is known only once its documents are read), else the default tab. */
export function resolveTab(param: string | null, hasPage = false): TeamTab {
  if (param === 'digest') return 'digest'
  if (param !== null && DOC_TAB.test(param)) return param as TeamTab
  return tabsOf(hasPage).find((t) => t.key === param)?.key ?? DEFAULT_TAB
}

/** What the strip shows for a run that wrote `docs` and, when it has ended, a summary: the Page tab (a team that builds a page), Result, then one tab
 *  per document the run wrote, then the Digest, Files, How it was made and the Map (D680). A tab appears only for what exists. The fixed tabs are looked up by key. */
export function tabsFor(docs: readonly DocRow[], digest: boolean, hasPage = false): Array<{ key: TeamTab; label: string }> {
  const fixed = (key: TeamTab): { key: TeamTab; label: string } => CENTER_TABS.find((t) => t.key === key) as { key: TeamTab; label: string }
  const own = documentRows(docs).map((d) => ({ key: docTabKey(d.id), label: d.tag || d.id.toUpperCase() }))
  return [...(hasPage ? [fixed('page')] : []), fixed('result'), ...own, ...(digest ? [{ key: 'digest' as const, label: 'Digest' }] : []), fixed('files'), fixed('how'), fixed('map')]
}

/** The tab strip (the choice lives in the URL's `?tab=`, so it survives a reload) and the body of the chosen tab. A pip shows while
 *  the run is running. `children` is the body of "How it was made"; the other tabs read the team and the saved run (`?run=`) from the
 *  address, the same place the page reads them. The strip wraps to a second row when it is wider than the page, so no tab is ever cut off. */
export function CenterTabs({
  tab,
  onTab,
  live,
  address,
  page,
  children,
}: {
  tab: TeamTab
  onTab: (tab: TeamTab) => void
  live: boolean
  /** The line under the tab strip while "How it was made" is open ("your team, live" / "how your project was made"; phase.ts addressText). */
  address: string
  /** The body of the Page tab; null when the team builds no page (and then the tab is not shown). */
  page: ReactNode | null
  children: ReactNode
}): ReactElement {
  const { deptId } = useParams()
  const [params] = useSearchParams()
  const run = params.get('run') || undefined
  const docs = useRunDocs(deptId ?? '', run, live)
  const rows = docs.status === 'ready' ? (docs.groups?.docs ?? []) : []
  const tabs = tabsFor(rows, docs.status === 'ready' && docs.digest !== null, page !== null)
  // a document or Digest tab the run does not have is not a page: the default one opens (a link to a document of an earlier run, say)
  const known = tabs.some((t) => t.key === tab)
  const shown: TeamTab = known || docs.status === 'loading' ? tab : DEFAULT_TAB
  const doc = shown.startsWith('doc-') ? documentRows(rows).find((d) => docTabKey(d.id) === shown) : undefined
  return (
    <div className="team-center">
      <div className="team-tabs" role="tablist" aria-label="What the team made">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`team-tab-${t.key}`}
            aria-selected={t.key === shown}
            aria-controls={`team-panel-${t.key}`}
            className={`team-tab${t.key === shown ? ' on' : ''}`}
            onClick={() => onTab(t.key)}
          >
            <span className="trunc">{t.label}</span>
            {live && (t.key === 'how' || t.key === 'map' || t.key === 'page') && <span className="team-pip-live" aria-hidden="true" />}
          </button>
        ))}
      </div>
      {shown === 'how' && <p className="team-address trunc">{address}</p>}
      <div className="team-panel" role="tabpanel" id={`team-panel-${shown}`} aria-labelledby={`team-tab-${shown}`}>
        {shown === 'page' && page !== null ? (
          page
        ) : shown === 'result' && deptId ? (
          <ResultTab dept={deptId} run={run} live={live} docs={docs} />
        ) : shown === 'map' && deptId ? (
          <MapTab dept={deptId} run={run} live={live} />
        ) : shown === 'files' && deptId ? (
          <FilesTab dept={deptId} run={run} live={live} docs={rows} />
        ) : doc && deptId ? (
          <DocTab dept={deptId} run={run} doc={doc} live={live} />
        ) : shown === 'digest' && docs.status === 'ready' && docs.digest ? (
          <DigestTab digest={docs.digest} />
        ) : shown.startsWith('doc-') || shown === 'digest' ? (
          <p className="team-none" role="status">
            Opening…
          </p>
        ) : (
          children
        )}
      </div>
    </div>
  )
}
