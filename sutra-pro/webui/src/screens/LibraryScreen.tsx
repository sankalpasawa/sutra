import '../styles/library-pro.css'
import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTeamList } from '../hooks/useTeamList'
import { TeamPicker } from './library/TeamPicker'
import { TemplatesTab } from './library/TemplatesTab'
import { SkillsTab } from './library/SkillsTab'
import { CatalogView } from './library/CatalogView'
import { RulesEditor } from './library/RulesEditor'
import { LibrarySearch, useCommitSearch } from './library/LibraryBits'
import { LIBRARY_TABS, addressOf, isLibraryTab, libraryParams, queryOf } from './library/libraryParams'
import type { LibraryTab } from './library/libraryParams'

/** Library (deck screen 10): four tabs that live in the address (`?tab=templates|skills|catalog|rules`), each with its own search and,
 *  where it lists many things, its own pager. Templates and Skills are separate: a template is listed when it is built in or an agent
 *  made it, a skill only when an agent made it (the server proves both). Catalog and Rules are about one team (`?team=`; the first
 *  team when none is given). User-facing name is "Library", never "Obsidian". */
export function LibraryScreen(): ReactElement {
  const [params, setParams] = useSearchParams()
  const tab = addressOf(params).tab
  const team = params.get('team') ?? ''
  const tabRefs = useRef<Partial<Record<LibraryTab, HTMLButtonElement | null>>>({})

  // An address that names a tab that does not exist is the Templates tab, and the address says so.
  const named = params.get('tab')
  useEffect(() => {
    if (named !== null && !isLibraryTab(named)) setParams(libraryParams({ tab: 'templates', team: team || undefined }), { replace: true })
  }, [named, team, setParams])

  // Switching tab keeps only the team: the search, the origin choice and the page belong to the tab they were made in.
  const pick = (next: LibraryTab, focus = false): void => {
    if (next !== tab) setParams(libraryParams({ tab: next, team: team || undefined }))
    if (focus) tabRefs.current[next]?.focus()
  }

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = LIBRARY_TABS.findIndex((t) => t.key === tab)
    const last = LIBRARY_TABS.length - 1
    const to =
      e.key === 'ArrowRight' ? (i + 1) % LIBRARY_TABS.length
      : e.key === 'ArrowLeft' ? (i + last) % LIBRARY_TABS.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : -1
    if (to < 0) return
    e.preventDefault()
    pick(LIBRARY_TABS[to].key, true)
  }

  return (
    <div className="lib">
      <div className="topbar lib-top">
        <div>
          <h1 className="bric">Library</h1>
          <div className="sub">
            The work your agents keep: the <strong>templates</strong> they fill, the <strong>skills</strong> they wrote, the
            <strong> finished artifacts</strong> they produce, and the <strong>standing rules</strong> you give each team.
          </div>
        </div>
      </div>

      <div className="lib-tabs" role="tablist" aria-label="Library sections" onKeyDown={onTabKey}>
        {LIBRARY_TABS.map((t) => (
          <button
            key={t.key}
            ref={(el) => {
              tabRefs.current[t.key] = el
            }}
            type="button"
            role="tab"
            id={`lib-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`lib-panel-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            className={tab === t.key ? 'on' : ''}
            onClick={() => pick(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="lib-panel" role="tabpanel" id={`lib-panel-${tab}`} aria-labelledby={`lib-tab-${tab}`}>
        {tab === 'templates' && <TemplatesTab />}
        {tab === 'skills' && <SkillsTab />}
        {(tab === 'catalog' || tab === 'rules') && <TeamPanel tab={tab} />}
      </div>
    </div>
  )
}

/** The two tabs that are about one team: a search and the team choice side by side, then the catalog or the rules. The teams are read
 *  (the shared team list, GET /api/departments) only here, so the Templates and Skills tabs ask nothing but their own page. */
function TeamPanel({ tab }: { tab: 'catalog' | 'rules' }): ReactElement {
  const [params, setParams] = useSearchParams()
  const teams = useTeamList()
  const onSearch = useCommitSearch()
  const q = queryOf(params)
  const activeDept = params.get('team') || teams.teams[0]?.id || ''
  const pickTeam = (id: string): void => setParams(libraryParams({ ...addressOf(params), team: id }), { replace: true })
  return (
    <>
      <div className="lib-toolbar">
        <LibrarySearch label={tab} value={q} onCommit={onSearch} />
        {teams.teams.length > 0 && <TeamPicker teams={teams.teams} value={activeDept} onChange={pickTeam} />}
      </div>
      <div className="lib-section-scroll">
        {tab === 'catalog' ? (
          <CatalogView dept={activeDept} query={q} />
        ) : teams.status === 'error' ? (
          <div className="rl-state" role="alert">
            Teams could not load right now.
          </div>
        ) : (
          <RulesEditor deptId={activeDept || null} query={q} />
        )}
      </div>
    </>
  )
}
