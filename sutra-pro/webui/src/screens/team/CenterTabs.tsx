import type { ReactElement, ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import type { TeamTab } from '../../lib/routes'
import { FilesTab } from './FilesTab'
import { ResultTab } from './ResultTab'

/** The centre's tabs, in the order the team page shows them. The Page tab is there only for a team that builds a page (`hasPage`). */
export const CENTER_TABS: ReadonlyArray<{ key: TeamTab; label: string }> = [
  { key: 'page', label: 'Page' },
  { key: 'result', label: 'Result' },
  { key: 'files', label: 'Files' },
  { key: 'how', label: 'How it was made' },
]

/** The tab a page opens on when its address names none (or an unknown one): how it was made, which a run has from its first minute. */
export const DEFAULT_TAB: TeamTab = 'how'

/** The tabs a team has: all of them, the Page tab only when it builds a page. */
export const tabsOf = (hasPage: boolean): ReadonlyArray<{ key: TeamTab; label: string }> => CENTER_TABS.filter((t) => hasPage || t.key !== 'page')

/** The tab a `?tab=` value names, else the default tab. `?tab=page` on a team that builds no page is no tab at all. */
export function resolveTab(param: string | null, hasPage = false): TeamTab {
  return tabsOf(hasPage).find((t) => t.key === param)?.key ?? DEFAULT_TAB
}

/** The tab strip (the choice lives in the URL's `?tab=`, so it survives a reload) and the body of the chosen tab. A pip shows while
 *  the run is running. `children` is the body of "How it was made"; Result and Files read the team and the saved run (`?run=`) from the
 *  address, the same place the page reads them. */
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
  return (
    <div className="team-center">
      <div className="team-tabs" role="tablist" aria-label="What the team made">
        {tabsOf(page !== null).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`team-tab-${t.key}`}
            aria-selected={t.key === tab}
            aria-controls={`team-panel-${t.key}`}
            className={`team-tab${t.key === tab ? ' on' : ''}`}
            onClick={() => onTab(t.key)}
          >
            <span className="trunc">{t.label}</span>
            {live && (t.key === 'how' || t.key === 'page') && <span className="team-pip-live" aria-hidden="true" />}
          </button>
        ))}
      </div>
      {tab === 'how' && <p className="team-address trunc">{address}</p>}
      <div className="team-panel" role="tabpanel" id={`team-panel-${tab}`} aria-labelledby={`team-tab-${tab}`}>
        {tab === 'page' && page !== null ? (
          page
        ) : tab === 'result' && deptId ? (
          <ResultTab dept={deptId} run={run} live={live} />
        ) : tab === 'files' && deptId ? (
          <FilesTab dept={deptId} run={run} live={live} />
        ) : (
          children
        )}
      </div>
    </div>
  )
}
