import '../styles/library-pro.css'
import { useCallback, useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { useTeamList } from '../hooks/useTeamList'
import { CatalogView } from './library/CatalogView'
import { LibrarySearch } from './library/LibraryBits'
import { RulesEditor } from './library/RulesEditor'
import { SkillsTab } from './library/SkillsTab'
import { TeamPicker } from './library/TeamPicker'
import { TemplatesTab } from './library/TemplatesTab'
import { LIBRARY_TABS, isLibraryTab, tabOf } from './library/libraryParams'
import type { LibraryTab } from './library/libraryParams'
import { useLibraryAddress } from './library/useLibraryAddress'

/** Catalog and Rules: both are about one team (`?team=`, the first team when the address names none) and each has its own search. */
function TeamTab({ tab }: { tab: 'catalog' | 'rules' }): ReactElement {
  const { params, q, change, pickTeam } = useLibraryAddress()
  const teams = useTeamList()
  const dept = params.get('team') || teams.teams[0]?.id || ''
  const onSearch = useCallback((text: string): void => change({ q: text }, true), [change])
  const noTeam = !dept && teams.status !== 'ready'

  return (
    <div className="lib-tab">
      <div className="lib-toolbar">
        <LibrarySearch label={tab} value={q} onCommit={onSearch} />
        {(teams.teams.length > 0 || dept) && <TeamPicker teams={teams.teams} value={dept} onChange={pickTeam} />}
      </div>
      <div className="lib-section-scroll">
        {noTeam ? (
          teams.status === 'error' ? (
            <div className="rl-state" role="alert">Teams could not load right now.</div>
          ) : (
            <div className="rl-state" role="status">Loading teams…</div>
          )
        ) : tab === 'catalog' ? (
          <CatalogView key={dept} dept={dept} query={q} />
        ) : (
          <RulesEditor key={dept} deptId={dept || null} query={q} />
        )}
      </div>
    </div>
  )
}

/** Library: four sections on four addresses (`/library?tab=templates|skills|catalog|rules`), each with its own search and its own pager.
 *  Templates and Skills are separate: what an agent made is listed, built-ins are marked, and a skill appears only when an agent wrote it.
 *  User-facing name is "Library", never "Obsidian". */
export function LibraryScreen(): ReactElement {
  const { params, openTab } = useLibraryAddress()
  const tab = tabOf(params)
  const asked = params.get('tab')
  const tabRefs = useRef<Partial<Record<LibraryTab, HTMLButtonElement | null>>>({})

  // an address naming a tab that does not exist shows Templates and says so in the address (Back does not return to it)
  useEffect(() => {
    if (asked !== null && !isLibraryTab(asked)) openTab('templates', true)
  }, [asked, openTab])

  const pick = (to: LibraryTab, focus = false): void => {
    openTab(to)
    if (focus) tabRefs.current[to]?.focus()
  }

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = LIBRARY_TABS.findIndex((t) => t.key === tab)
    const n = LIBRARY_TABS.length
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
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
            The work your agents keep: the <strong>templates</strong> they fill, the <strong>skills</strong> they wrote, the{' '}
            <strong>finished artifacts</strong> they produce, and the <strong>standing rules</strong> you give each team.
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
            aria-controls={`lib-panel-${t.key}`}
            aria-selected={tab === t.key}
            tabIndex={tab === t.key ? 0 : -1}
            className={tab === t.key ? 'on' : ''}
            onClick={() => pick(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <section role="tabpanel" id={`lib-panel-${tab}`} aria-labelledby={`lib-tab-${tab}`} className="lib-panel">
        {tab === 'templates' && <TemplatesTab />}
        {tab === 'skills' && <SkillsTab onOpenRules={() => pick('rules')} />}
        {(tab === 'catalog' || tab === 'rules') && <TeamTab key={tab} tab={tab} />}
      </section>
    </div>
  )
}
