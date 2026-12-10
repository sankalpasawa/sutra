import '../../styles/sidebar-sections.css'
import '../../styles/sidebar-projects.css'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { DragEvent, KeyboardEvent, ReactElement } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '../ui/Icon'
import { Fold } from '../ui/Fold'
import { StatusDot } from './StatusDot'
import type { Project } from '../../api/types'
import {
  MAX_SECTIONS,
  SECTION_NAME_CHARS,
  TOO_MANY_SECTIONS,
  cleanSectionName,
  filterGrouped,
  findWords,
  groupProjects,
  isArchivedOnItsOwn,
  isArchivedTeam,
  nameMatches,
  sectionOfTeam,
} from '../../api/sections'
import type { GroupedProjects, SectionEntry, SectionsDoc } from '../../api/sections'
import { sectionsStore, useSectionsStore } from '../../hooks/useSections'
import { useFind } from '../../hooks/useFind'
import type { FindTeam, FindChat } from '../../api/find'
import type { TeamRow } from '../../api/orgTeams'
import type { TeamListStatus } from '../../hooks/useTeamList'
import {
  TEAM_NAME_CHARS,
  cleanTeamName,
  deleteErrorWords,
  deleteQuestion,
  hideTeam,
  renameErrorWords,
  renameTeam,
  teamNameProblem,
} from '../../api/teams'
import { projectRoute, teamRoute } from '../../lib/routes'

/** How a name box was left: Enter keeps the name, Escape drops it, leaving the box keeps a typed name. */
type Finish = 'enter' | 'escape' | 'blur'

/** The groups that are not one of the owner's sections. */
const ALL = 'all'
const PLANS = 'plans'
const ARCHIVED = 'archived'
/** The sidebar is navigation, not a paged list: a group shows at most this many rows, then a link to Work. */
export const ROW_CAP = 30
/** What a dragged project row carries: its team id. */
const DRAG_TYPE = 'application/x-sutra-project'

/** The words of the Undo toast, one per kind of change. */
const movedWords = (project: string, where: string): string => `Moved ${project} to ${where}.`

/** The groups that hold what the route shows (the Archived group and the archived section both, for a project in one), or
 *  none when that is not known yet (the team or the sections are still being read) or the route shows no team or plan of the
 *  sidebar. Derived, never saved: it only opens groups, for this visit. */
function groupsOfRoute(pathname: string, doc: SectionsDoc, teams: TeamRow[], plans: Project[], ready: boolean): string[] {
  const team = /^\/team\/([^/]+)/.exec(pathname)
  if (team) {
    const id = decodeURIComponent(team[1])
    if (!ready || !teams.some((t) => t.id === id)) return []
    if (isArchivedOnItsOwn(doc, id)) return [ARCHIVED]
    const sid = sectionOfTeam(doc, id)
    if (sid === null) return [ALL]
    return doc.sections.find((s) => s.id === sid)?.archived ? [ARCHIVED, sid] : [sid]
  }
  const plan = /^\/project\/([^/]+)/.exec(pathname)
  return plan && plans.some((p) => p.id === decodeURIComponent(plan[1])) ? [PLANS] : []
}

/** The projects part of the sidebar. A "project" is a TEAM (a department, page `/team/<id>`): the rows come from the one
 *  shared team list, never from the plans (`prj_…`), so rename, delete and the owner's sections all speak team ids.
 *
 *    [Find a project]             filters the sidebar live AND searches the whole org (name/purpose/transcripts)
 *    MY SECTIONS  +               the owner's own groups (GET/PUT /api/sections): + names a new one
 *      > Clients (2)  ...         every group starts CLOSED; ... renames or deletes the section
 *          * a project  ...       each project's own ... menu: Open, Rename, Move to section, Delete
 *      > All projects (3)         every project in no section
 *      > Multi-team plans (1)     the orchestrator's plans (only when there is one): a plan is not a team, so no menu
 *
 *  A group opens only on the owner's click, on a search that matches it, or to show the page that is open (a reveal: kept in
 *  this visit only, never written to the sections document). A section the owner left open on purpose stays open. */
export function SidebarProjects({
  teams,
  teamsStatus,
  reload,
  plans,
}: {
  teams: TeamRow[]
  teamsStatus: TeamListStatus
  reload?: () => void
  plans: Project[]
}): ReactElement {
  const snap = useSectionsStore()
  const find = useFind()
  const navigate = useNavigate()
  const location = useLocation()
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState('')
  const [reveal, setReveal] = useState<{ id: string; focus: boolean } | null>(null)
  const [fresh, setFresh] = useState('')
  // a new section the owner is making FOR a project: the project moves into it once it is made (project_rail.js addfor)
  const [pendingTeam, setPendingTeam] = useState('')
  // the project being renamed inline, and the last project error (rename/delete), shown in the sidebar
  const [renamingTeam, setRenamingTeam] = useState('')
  const [projectError, setProjectError] = useState('')
  const heads = useRef(new Map<string, HTMLElement>())
  const addButton = useRef<HTMLButtonElement>(null)

  // the groups opened in this visit (a reveal or a click); a section's own saved fold is `collapsed`
  const routeGroups = groupsOfRoute(location.pathname, snap.doc, teams, plans, snap.status === 'ready' && teamsStatus === 'ready')
  const routeKey = routeGroups.join(' ')
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(routeGroups))
  const open = (key: string): void => setOpened((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  const shut = (key: string): void =>
    setOpened((prev) => {
      if (!prev.has(key)) return prev
      const next = new Set(prev)
      next.delete(key)
      return next
    })
  // the page that is open is shown on arrival and when the route (or where the team is filed) changes; a re-render never
  // undoes the owner's own close
  useEffect(() => {
    for (const key of routeKey ? routeKey.split(' ') : []) open(key)
  }, [routeKey])

  const query = find.query
  const words = useMemo(() => findWords(query), [query])
  const finding = words.length > 0
  const grouped = useMemo(() => groupProjects(snap.doc, teams), [snap.doc, teams])
  const shown = useMemo(() => filterGrouped(grouped, words), [grouped, words])
  const shownPlans = useMemo(() => (finding ? plans.filter((p) => nameMatches(p.name, words)) : plans), [plans, finding, words])
  const archivedCount = shown.archivedProjects.length + shown.archivedSections.reduce((n, g) => n + g.projects.length, 0)
  const anyArchived = grouped.archivedProjects.length + grouped.archivedSections.length > 0
  const nothing =
    finding && shown.sections.length === 0 && shown.rest.length === 0 && shownPlans.length === 0 && shown.archivedSections.length === 0 && shown.archivedProjects.length === 0

  // the projects already shown in the sidebar, so the cross-org panel only adds what the sidebar does not hold
  const visibleIds = useMemo(() => {
    const ids = new Set<string>()
    for (const g of shown.sections) for (const p of g.projects) ids.add(p.id)
    for (const p of shown.rest) ids.add(p.id)
    for (const p of shown.archivedProjects) ids.add(p.id)
    for (const g of shown.archivedSections) for (const p of g.projects) ids.add(p.id)
    return ids
  }, [shown])
  const extraTeams: FindTeam[] = (find.result?.teams ?? []).filter((t) => !visibleIds.has(t.teamId))
  const chats: FindChat[] = find.result?.chats ?? []
  const showOrgPanel = finding && (find.status === 'searching' || find.status === 'error' || extraTeams.length > 0 || chats.length > 0)

  // bring a section into view once it is drawn: the one just made, or the one just renamed
  useEffect(() => {
    if (!reveal) return
    if (!snap.doc.sections.some((s) => s.id === reveal.id)) {
      setReveal(null)
      return
    }
    const head = heads.current.get(reveal.id)
    if (!head) return
    if (reveal.focus) head.focus()
    head.scrollIntoView?.({ block: 'nearest' })
    setReveal(null)
  }, [reveal, shown, snap.doc])

  const register =
    (id: string) =>
    (el: HTMLElement | null): void => {
      if (el) heads.current.set(id, el)
      else heads.current.delete(id)
    }

  function startAdding(): void {
    if (adding) {
      setAdding(false)
      setPendingTeam('')
      return
    }
    if (snap.status === 'ready' && snap.doc.sections.length >= MAX_SECTIONS) {
      sectionsStore.report(TOO_MANY_SECTIONS)
      return
    }
    if (snap.status === 'error') void sectionsStore.reload()
    sectionsStore.dismiss()
    setRenaming('')
    setPendingTeam('')
    setAdding(true)
  }

  function finishAdding(name: string | null, how: Finish): void {
    setAdding(false)
    const forTeam = pendingTeam
    setPendingTeam('')
    // an empty name is dropped, as the old rail does
    if (name === null || cleanSectionName(name) === '') {
      if (how !== 'blur') addButton.current?.focus()
      return
    }
    void sectionsStore.add(name).then((out) => {
      if (out.ok) {
        if (forTeam) {
          sectionsStore.move(forTeam, out.id) // the project this section was made for goes into it
          open(out.id) // and the section that now holds it is shown (this visit only)
        }
        find.clear() // the new section is never hidden by an old search
        setFresh(out.id)
        setReveal({ id: out.id, focus: how !== 'blur' && !forTeam })
      } else if (how !== 'blur') {
        addButton.current?.focus()
      }
    })
  }

  function finishRenaming(id: string, name: string | null, how: Finish): void {
    setRenaming('')
    if (name !== null && cleanSectionName(name) !== '') sectionsStore.rename(id, name)
    if (how !== 'blur') setReveal({ id, focus: true })
  }

  function deleteSection(id: string): void {
    sectionsStore.remove(id)
    addButton.current?.focus()
  }

  /** A section's own head was clicked. A section opened only for this visit closes without a save; one the owner left open
   *  on purpose (`collapsed: false`) is folded shut the saved way. */
  function toggleSection(section: SectionEntry): void {
    if (opened.has(section.id)) {
      shut(section.id)
      if (!section.collapsed) sectionsStore.toggle(section.id)
    } else {
      sectionsStore.toggle(section.id)
    }
  }

  const toggleLocal = (key: string): void => (opened.has(key) ? shut(key) : open(key))

  /* ---- the per-project menu's actions (every id here is a TEAM id: PATCH/DELETE /api/teams/<id>) ---- */

  function finishRenamingTeam(team: TeamRow, name: string | null, how: Finish): void {
    setRenamingTeam('')
    const clean = cleanTeamName(name)
    if (name === null || clean === '' || clean === team.name) return
    const problem = teamNameProblem(clean)
    if (problem) {
      setProjectError(problem)
      return
    }
    setProjectError('')
    void renameTeam(team.id, clean).then(
      () => reload?.(),
      (err: unknown) => setProjectError(renameErrorWords(err)),
    )
    void how
  }

  function deleteProject(team: TeamRow): void {
    setProjectError('')
    const ask = typeof window !== 'undefined' ? window.confirm : null
    if (ask && !ask(deleteQuestion(team.name))) return
    void hideTeam(team.id).then(
      (hidden) => {
        if (!hidden) {
          setProjectError('That project could not be deleted.')
          return
        }
        // no empty entry left in its section, then refresh the list; leave its page if it is the one open
        if (sectionOfTeam(snap.doc, team.id) !== null || isArchivedOnItsOwn(snap.doc, team.id)) sectionsStore.move(team.id, null)
        reload?.()
        if (location.pathname === teamRoute(team.id)) navigate('/')
      },
      (err: unknown) => setProjectError(deleteErrorWords(err)),
    )
  }

  /* ---- dragging a project onto a group (the menu's "Move to section" stays the keyboard path) ---- */

  const [dragId, setDragId] = useState('')
  const [dragOver, setDragOver] = useState('')

  /** The handlers of one place a project can be dropped on: `key` marks it while a project is over it, `onProject` does the move. */
  function dropProps(key: string, onProject: (t: TeamRow) => void) {
    return {
      onDragOver: (e: DragEvent<HTMLElement>): void => {
        if (!dragId) return // a file or a text from outside the app is not a project
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
        setDragOver(key)
      },
      onDragLeave: (e: DragEvent<HTMLElement>): void => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver((now) => (now === key ? '' : now))
      },
      onDrop: (e: DragEvent<HTMLElement>): void => {
        if (!dragId) return
        e.preventDefault()
        e.stopPropagation()
        const id = e.dataTransfer?.getData(DRAG_TYPE) || dragId
        setDragId('')
        setDragOver('')
        const team = teams.find((t) => t.id === id)
        if (team) onProject(team)
      },
    }
  }

  /* ---- moving and archiving (each one shows the Undo toast) ---- */

  function moveProject(t: TeamRow, sectionId: string | null): void {
    const where = sectionId === null ? 'All projects' : (snap.doc.sections.find((s) => s.id === sectionId)?.name ?? '')
    sectionsStore.move(t.id, sectionId, movedWords(t.name, where))
    open(sectionId ?? ALL) // where it went is shown (this visit only)
  }

  function archiveProject(t: TeamRow): void {
    sectionsStore.archiveTeam(t.id, `Archived ${t.name}.`)
    open(ARCHIVED)
  }

  function unarchiveProject(t: TeamRow): void {
    const label = `${t.name} is back in All projects.`
    if (isArchivedOnItsOwn(snap.doc, t.id)) sectionsStore.unarchiveTeam(t.id, label)
    else sectionsStore.move(t.id, null, label) // it sat in an archived section: leaving it is the same move
    open(ALL)
  }

  function archiveSection(section: SectionEntry): void {
    sectionsStore.archiveSection(section.id, `Archived the section ${section.name}.`)
    open(ARCHIVED)
  }

  function unarchiveSection(section: SectionEntry): void {
    sectionsStore.unarchiveSection(section.id, `The section ${section.name} is back in your sections.`)
  }

  const rowProps = {
    sections: snap.doc.sections.filter((s) => !s.archived),
    sectionOf: (id: string) => sectionOfTeam(snap.doc, id),
    archivedOf: (id: string) => isArchivedTeam(snap.doc, id),
    renamingTeam,
    onOpen: (t: TeamRow) => navigate(teamRoute(t.id)),
    onStartRename: (t: TeamRow) => {
      setProjectError('')
      setAdding(false)
      setRenaming('')
      setRenamingTeam(t.id)
    },
    onFinishRename: finishRenamingTeam,
    onMove: moveProject,
    onArchive: archiveProject,
    onUnarchive: unarchiveProject,
    onNewSectionFor: (t: TeamRow) => {
      setProjectError('')
      setRenaming('')
      setPendingTeam(t.id)
      setAdding(true)
    },
    onDelete: deleteProject,
    onDragStart: (t: TeamRow, e: DragEvent<HTMLElement>) => {
      if (e.dataTransfer) {
        e.dataTransfer.setData(DRAG_TYPE, t.id) // Firefox starts no drag without data
        e.dataTransfer.effectAllowed = 'move'
      }
      setDragId(t.id)
    },
    onDragEnd: () => {
      setDragId('')
      setDragOver('')
    },
  }

  const ready = teamsStatus === 'ready'

  /** One of the owner's sections (or an archived one, drawn inside the Archived group). */
  function renderSection({ section, projects: rows }: { section: SectionEntry; projects: TeamRow[] }, archived: boolean): ReactElement {
    const isOpen = finding || opened.has(section.id) || (!archived && !section.collapsed)
    const target = !archived ? dropProps(section.id, (t) => moveProject(t, section.id)) : {}
    return (
      <div
        key={section.id}
        className={`sb-sec${archived ? ' sb-sec-archived' : ''}${fresh === section.id ? ' sb-sec-new' : ''}${dragOver === section.id ? ' sb-over' : ''}`}
        onAnimationEnd={(e) => {
          if (e.animationName === 'sb-new') setFresh('')
        }}
        {...target}
      >
        {renaming === section.id ? (
          <NameBox
            initial={section.name}
            label={`New name for ${section.name}`}
            onDone={(name, how) => finishRenaming(section.id, name, how)}
          />
        ) : (
          <div className="sb-secrow">
            <GroupHead
              name={section.name}
              count={rows.length}
              open={isOpen}
              fixed={finding}
              headRef={register(section.id)}
              title={archived ? 'Click to fold' : 'Click to fold. Double-click to rename.'}
              onToggle={() => (archived ? toggleLocal(section.id) : toggleSection(section))}
              onRename={
                archived
                  ? undefined
                  : () => {
                      setAdding(false)
                      setRenaming(section.id)
                    }
              }
            />
            <SectionMenu
              name={section.name}
              archived={archived}
              projects={rows.length}
              onRename={() => {
                setAdding(false)
                setRenaming(section.id)
              }}
              onArchive={() => (archived ? unarchiveSection(section) : archiveSection(section))}
              onDelete={() => deleteSection(section.id)}
            />
          </div>
        )}
        <Fold open={isOpen}>
          {rows.length > 0 ? (
            <Rows teams={rows} {...rowProps} />
          ) : archived ? (
            <p className="sb-empty">No projects in this section.</p>
          ) : (
            <p className="sb-empty sb-dropzone">Drag projects here</p>
          )}
        </Fold>
      </div>
    )
  }

  return (
    <div className="sb-projects" aria-busy={snap.saving || undefined}>
      <div className="sb-findwrap">
        <div className="sb-find" role="search">
          <Icon name="search" size={14} />
          <input
            type="search"
            value={query}
            onChange={(e) => find.setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query !== '') {
                e.preventDefault()
                e.stopPropagation()
                find.clear()
              }
            }}
            placeholder="Find a project"
            aria-label="Find a project"
            maxLength={200}
            autoComplete="off"
            spellCheck={false}
          />
          {query !== '' && (
            <button type="button" className="sb-find-x" aria-label="Clear search" onClick={() => find.clear()}>
              <Icon name="close" size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="sechead">
        <span className="label">My sections</span>
        <button
          ref={addButton}
          type="button"
          className="iconbtn"
          aria-label="New section"
          title="New section"
          aria-expanded={adding}
          onMouseDown={(e) => {
            if (adding) e.preventDefault()
          }}
          onClick={startAdding}
        >
          <Icon name="plus" size={14} />
        </button>
      </div>

      {(snap.error || projectError) && (
        <div className="sb-err" role="alert">
          <span>{projectError || snap.error}</span>
          <button
            type="button"
            aria-label="Dismiss"
            title="Dismiss"
            onClick={() => (projectError ? setProjectError('') : sectionsStore.dismiss())}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
      {snap.status === 'error' && (
        <p className="sb-note">
          Your sections could not be loaded.{' '}
          <button type="button" className="sb-link" onClick={() => void sectionsStore.reload()}>
            Try again
          </button>
        </p>
      )}
      {teamsStatus === 'error' && (
        <p className="sb-note">
          Your projects could not be loaded.{' '}
          <button type="button" className="sb-link" onClick={() => reload?.()}>
            Try again
          </button>
        </p>
      )}
      {adding && <NameBox initial="" label="Name of the new section" onDone={finishAdding} />}

      <p className={nothing && !showOrgPanel ? 'sb-none' : 'sr-only'} role="status">
        {finding ? foundText(shown, shownPlans.length) : ''}
      </p>

      {shown.sections.map((group) => renderSection(group, false))}

      {(!finding || shown.rest.length > 0) && (
        <div className={`sb-sec sb-all${dragOver === ALL ? ' sb-over' : ''}`} {...dropProps(ALL, (t) => moveProject(t, null))}>
          <div className="sb-secrow">
            <GroupHead
              name="All projects"
              count={ready ? shown.rest.length : null}
              open={finding || opened.has(ALL)}
              fixed={finding}
              onToggle={() => toggleLocal(ALL)}
            />
          </div>
          <Fold open={finding || opened.has(ALL)}>
            {shown.rest.length > 0 ? (
              <Rows teams={shown.rest} {...rowProps} />
            ) : (
              ready && <p className="sb-empty">{teams.length > 0 ? 'Every project is in a section.' : 'No projects yet. Start one with New project.'}</p>
            )}
          </Fold>
        </div>
      )}

      {shownPlans.length > 0 && (
        <div className="sb-sec sb-plans">
          <div className="sb-secrow">
            <GroupHead
              name="Multi-team plans"
              count={shownPlans.length}
              open={finding || opened.has(PLANS)}
              fixed={finding}
              onToggle={() => toggleLocal(PLANS)}
            />
          </div>
          <Fold open={finding || opened.has(PLANS)}>
            <div className="sidebar-projects">
              {shownPlans.slice(0, ROW_CAP).map((p) => (
                <NavLink key={p.id} to={projectRoute(p.id)} className={({ isActive }) => `projrow${isActive ? ' sel' : ''}`}>
                  <StatusDot status={p.status} />
                  <span className="label">{p.name}</span>
                </NavLink>
              ))}
              <MoreInWork total={shownPlans.length} />
            </div>
          </Fold>
        </div>
      )}

      {/* the Archived group: when something is archived (or a project is being dragged, so it has somewhere to go), closed until the owner opens it, last in the list */}
      {(anyArchived || dragId !== '') && (!finding || archivedCount > 0) && (
        <div className={`sb-sec sb-archived${dragOver === ARCHIVED ? ' sb-over' : ''}`} {...dropProps(ARCHIVED, archiveProject)}>
          <div className="sb-secrow">
            <GroupHead
              name="Archived"
              count={archivedCount}
              open={finding || opened.has(ARCHIVED)}
              fixed={finding}
              onToggle={() => toggleLocal(ARCHIVED)}
            />
          </div>
          <Fold open={finding || opened.has(ARCHIVED)}>
            {shown.archivedProjects.length > 0 && <Rows teams={shown.archivedProjects} {...rowProps} />}
            {shown.archivedSections.map((group) => renderSection(group, true))}
          </Fold>
        </div>
      )}

      {showOrgPanel && <OrgFindPanel status={find.status} error={find.error} teams={extraTeams} chats={chats} truncated={find.result?.truncated === true} onOpen={(route) => navigate(route)} />}

      {snap.undo && (
        <div className="sb-undo" role="status">
          <span className="sb-undo-text">{snap.undo.label}</span>
          <button type="button" className="sb-undo-btn" onClick={() => sectionsStore.undo()}>
            Undo
          </button>
        </div>
      )}
    </div>
  )
}

/** A group's head: the caret, its name and how many it holds. While a search is on it is plain text (the search opens what
 *  matches). The count is for the eye (aria-hidden), so the button's name stays the group's own name. */
function GroupHead({
  name,
  count,
  open,
  fixed,
  headRef,
  title,
  onToggle,
  onRename,
}: {
  name: string
  count: number | null
  open: boolean
  fixed: boolean
  headRef?: (el: HTMLElement | null) => void
  title?: string
  onToggle: () => void
  /** A double-click on the name (two clicks fold and unfold it again, so the fold is as it was). */
  onRename?: () => void
}): ReactElement {
  const body = (
    <>
      <Icon name="chevron" size={14} className="sb-caret" />
      <span className="sb-secname">{name}</span>
      {count !== null && (
        <span className="sb-count" aria-hidden="true">
          ({count})
        </span>
      )}
    </>
  )
  if (fixed) {
    return (
      <div className="sb-sectoggle sb-static" tabIndex={-1} ref={headRef}>
        {body}
      </div>
    )
  }
  return (
    <button type="button" className="sb-sectoggle" aria-expanded={open} ref={headRef} title={title} onClick={onToggle} onDoubleClick={onRename}>
      {body}
    </button>
  )
}

/** "See all N in Work": a group shows at most ROW_CAP rows; the rest are in Work. */
function MoreInWork({ total }: { total: number }): ReactElement | null {
  if (total <= ROW_CAP) return null
  return (
    <NavLink to="/work" className="sb-more-work">
      See all {total} in Work
    </NavLink>
  )
}

/** The cross-org results: teams and divisions found by name, purpose or a task's words, then the chat hits — the part the
 *  sidebar list cannot show because those projects are not in the sidebar (team_find.js html()). */
function OrgFindPanel({
  status,
  error,
  teams,
  chats,
  truncated,
  onOpen,
}: {
  status: string
  error: string
  teams: FindTeam[]
  chats: FindChat[]
  truncated: boolean
  onOpen: (route: string) => void
}): ReactElement {
  return (
    <div className="sb-orgfind" aria-label="Found across your org">
      <p className="sb-orgfind-h">Across your org</p>
      {status === 'searching' && <p className="sb-orgfind-note">Searching…</p>}
      {status === 'error' && (
        <p className="sb-orgfind-note" role="alert">
          {error}
        </p>
      )}
      {teams.length > 0 && (
        <div className="sb-orgfind-group" role="list">
          {teams.map((t) => (
            <button
              key={t.teamId}
              type="button"
              role="listitem"
              className="sb-orgfind-row"
              disabled={!t.route}
              onClick={() => t.route && onOpen(t.route)}
            >
              <span className="sb-orgfind-name">{t.label}</span>
              {t.why && <span className="sb-orgfind-why">{t.why}</span>}
            </button>
          ))}
          {truncated && <p className="sb-orgfind-note">More match. Add a word to narrow it.</p>}
        </div>
      )}
      {chats.length > 0 && (
        <div className="sb-orgfind-group">
          <p className="sb-orgfind-sub">In chats</p>
          {chats.map((c) => (
            <div key={c.sessionId} className="sb-orgfind-chat">
              <span className="sb-orgfind-name">{c.title}</span>
              {c.snippet && (
                <span className="sb-orgfind-why">
                  {c.snippet}
                  {c.older ? ' · older chat' : ''}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** What the find box found, for the status line ("Nothing found." is the only part shown on screen). */
function foundText(shown: GroupedProjects<TeamRow>, plans: number): string {
  const sections = shown.sections.length
  const projects = shown.sections.reduce((n, g) => n + g.projects.length, 0) + shown.rest.length + plans
  if (sections === 0 && projects === 0) return 'Nothing found.'
  const parts: string[] = []
  if (sections > 0) parts.push(`${sections} ${sections === 1 ? 'section' : 'sections'}`)
  if (projects > 0) parts.push(`${projects} ${projects === 1 ? 'project' : 'projects'}`)
  return `Found ${parts.join(' and ')}.`
}

interface RowProps {
  /** The sections a project can be moved into (not the archived ones). */
  sections: SectionEntry[]
  sectionOf: (id: string) => string | null
  /** The project is in the Archived group (on its own, or in an archived section). */
  archivedOf: (id: string) => boolean
  renamingTeam: string
  onOpen: (t: TeamRow) => void
  onStartRename: (t: TeamRow) => void
  onFinishRename: (t: TeamRow, name: string | null, how: Finish) => void
  onMove: (t: TeamRow, sectionId: string | null) => void
  onArchive: (t: TeamRow) => void
  onUnarchive: (t: TeamRow) => void
  onNewSectionFor: (t: TeamRow) => void
  onDelete: (t: TeamRow) => void
  onDragStart: (t: TeamRow, e: DragEvent<HTMLElement>) => void
  onDragEnd: () => void
}

function Rows({ teams, ...row }: { teams: TeamRow[] } & RowProps): ReactElement {
  return (
    <div className="sidebar-projects">
      {teams.slice(0, ROW_CAP).map((t) =>
        row.renamingTeam === t.id ? (
          <div className="projrow projrow-renaming" key={t.id}>
            <StatusDot tone={t.tone} word={t.word} still={t.quietS !== undefined} />
            <NameBox
              initial={t.name}
              label={`New name for ${t.name}`}
              maxLength={TEAM_NAME_CHARS}
              onDone={(name, how) => row.onFinishRename(t, name, how)}
            />
          </div>
        ) : (
          <div className="projrow-wrap" key={t.id} draggable onDragStart={(e) => row.onDragStart(t, e)} onDragEnd={row.onDragEnd}>
            <NavLink to={teamRoute(t.id)} draggable={false} className={({ isActive }) => `projrow${isActive ? ' sel' : ''}`}>
              <StatusDot tone={t.tone} word={t.word} still={t.quietS !== undefined} />
              <span className="label">{t.name}</span>
            </NavLink>
            <ProjectMenu project={t} {...row} />
          </div>
        ),
      )}
      <MoreInWork total={teams.length} />
    </div>
  )
}

/** A project's own "..." menu: Open, Rename, Move to section (the sections, then No section and New section…), Delete
 *  (project_rail.js projectMenuHtml). Arrow keys move, Escape closes and returns to the button. */
function ProjectMenu({
  project,
  sections,
  sectionOf,
  archivedOf,
  onOpen,
  onStartRename,
  onMove,
  onArchive,
  onUnarchive,
  onNewSectionFor,
  onDelete,
}: { project: TeamRow } & Omit<RowProps, 'renamingTeam' | 'onFinishRename' | 'onDragStart' | 'onDragEnd'>): ReactElement {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const archived = archivedOf(project.id)
  const inSection = archived ? null : sectionOf(project.id)
  const working = project.tone === 'making'

  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const away = (e: MouseEvent): void => {
      const target = e.target as Node
      if (!menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])
    const at = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      button.current?.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      items[(at + step + items.length) % items.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus()
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  const choose =
    (act: () => void) =>
    (): void => {
      setOpen(false)
      act()
    }

  return (
    <div className="sb-menuwrap projrow-menu">
      <button
        ref={button}
        type="button"
        className="iconbtn sb-more projrow-more"
        aria-label={`More for ${project.name}`}
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen((o) => !o)
        }}
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div ref={menu} id={menuId} className="sb-menu projrow-popup" role="menu" aria-label={`${project.name} options`} onKeyDown={onKeyDown}>
          <button type="button" role="menuitem" tabIndex={-1} className="sb-mi" onClick={choose(() => onOpen(project))}>
            Open
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className="sb-mi" onClick={choose(() => onStartRename(project))}>
            Rename
          </button>
          <p className="sb-mhead">Move to section</p>
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={inSection === s.id}
              tabIndex={-1}
              className="sb-mi sb-mi-check"
              onClick={choose(() => onMove(project, s.id))}
            >
              {s.name}
            </button>
          ))}
          {inSection !== null && (
            <button type="button" role="menuitem" tabIndex={-1} className="sb-mi" onClick={choose(() => onMove(project, null))}>
              No section
            </button>
          )}
          <button type="button" role="menuitem" tabIndex={-1} className="sb-mi" onClick={choose(() => onNewSectionFor(project))}>
            New section…
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="sb-mi"
            onClick={choose(() => (archived ? onUnarchive(project) : onArchive(project)))}
          >
            {archived ? 'Unarchive' : 'Archive'}
            <span className="sb-mi-note">{archived ? 'Back in All projects' : 'Moves it to Archived'}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="sb-mi sb-mi-bad"
            disabled={working}
            onClick={choose(() => onDelete(project))}
          >
            Delete
            {working && <span className="sb-mi-note">Working. Stop it first.</span>}
          </button>
        </div>
      )}
    </div>
  )
}

/** The box a section or a project is named in. Enter keeps the name, Escape drops it, and leaving the box keeps what was
 *  typed. `maxLength` is the section limit by default, the project limit (80) when a project is renamed. */
function NameBox({
  initial,
  label,
  maxLength = SECTION_NAME_CHARS,
  onDone,
}: {
  initial: string
  label: string
  maxLength?: number
  onDone: (name: string | null, how: Finish) => void
}): ReactElement {
  const [value, setValue] = useState(initial)
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  const hintId = useId()

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  const finish = (name: string | null, how: Finish): void => {
    if (done.current) return
    done.current = true
    onDone(name, how)
  }

  return (
    <form
      className="sb-namebox"
      onSubmit={(e) => {
        e.preventDefault()
        finish(value, 'enter')
      }}
    >
      <input
        ref={input}
        className="sb-input"
        type="text"
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        aria-describedby={hintId}
        placeholder="Name"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            finish(null, 'escape')
          }
        }}
        onBlur={() => finish(value, 'blur')}
      />
      <p id={hintId} className="sb-hint">
        Enter to save, Esc to cancel
      </p>
    </form>
  )
}

/** A section's "..." menu: Rename, Archive section (Unarchive section), Delete section. Arrow keys move, Escape closes and returns to the button. */
function SectionMenu({
  name,
  archived,
  projects,
  onRename,
  onArchive,
  onDelete,
}: {
  name: string
  /** The section is in the Archived group: it offers Unarchive and no Rename. */
  archived: boolean
  projects: number
  onRename: () => void
  onArchive: () => void
  onDelete: () => void
}): ReactElement {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const away = (e: MouseEvent): void => {
      const target = e.target as Node
      if (!menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const at = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      button.current?.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      items[(at + step + items.length) % items.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus()
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  const choose =
    (act: () => void) =>
    (): void => {
      setOpen(false)
      act()
    }

  return (
    <div className="sb-menuwrap">
      <button
        ref={button}
        type="button"
        className="iconbtn sb-more"
        aria-label={`More for section ${name}`}
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div ref={menu} id={menuId} className="sb-menu" role="menu" aria-label={`${name} options`} onKeyDown={onKeyDown}>
          {!archived && (
            <button type="button" role="menuitem" tabIndex={-1} className="sb-mi" onClick={choose(onRename)}>
              Rename
            </button>
          )}
          <button type="button" role="menuitem" tabIndex={-1} className="sb-mi" onClick={choose(onArchive)}>
            {archived ? 'Unarchive section' : 'Archive section'}
            <span className="sb-mi-note">
              {archived
                ? 'Back in your sections, with its projects'
                : projects > 0
                  ? `Moves it and its ${projects} ${projects === 1 ? 'project' : 'projects'} to Archived`
                  : 'Moves it to Archived'}
            </span>
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className="sb-mi sb-mi-bad" onClick={choose(onDelete)}>
            Delete section
            <span className="sb-mi-note">Its projects go back to All projects.</span>
          </button>
        </div>
      )}
    </div>
  )
}
