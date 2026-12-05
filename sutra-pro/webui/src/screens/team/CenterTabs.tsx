import type { ReactElement, ReactNode } from 'react'
import type { TeamTab } from '../../lib/routes'

/** The centre's tabs. Only a tab whose body exists is listed: a `?tab=` naming one that is not here yet falls back to the first. */
export const CENTER_TABS: ReadonlyArray<{ key: TeamTab; label: string }> = [{ key: 'how', label: 'How it was made' }]

/** The tab a `?tab=` value names, else the first tab. */
export function resolveTab(param: string | null): TeamTab {
  return CENTER_TABS.find((t) => t.key === param)?.key ?? CENTER_TABS[0].key
}

/** The tab strip (the choice lives in the URL's `?tab=`, so it survives a reload) and the body of the chosen tab. A pip shows while
 *  the run is running. */
export function CenterTabs({
  tab,
  onTab,
  live,
  children,
}: {
  tab: TeamTab
  onTab: (tab: TeamTab) => void
  live: boolean
  children: ReactNode
}): ReactElement {
  return (
    <div className="team-center">
      <div className="team-tabs" role="tablist" aria-label="What the team made">
        {CENTER_TABS.map((t) => (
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
            {live && <span className="team-pip-live" aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="team-panel" role="tabpanel" id={`team-panel-${tab}`} aria-labelledby={`team-tab-${tab}`}>
        {children}
      </div>
    </div>
  )
}
