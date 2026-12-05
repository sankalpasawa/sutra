import '../../styles/sidebar-sections.css'
import '../../styles/sidebar-projects.css'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Icon } from '../ui/Icon'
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
  sectionOfTeam,
} from '../../api/sections'
import type { GroupedProjects, SectionEntry } from '../../api/sections'
import { sectionsStore, useSectionsStore } from '../../hooks/useSections'
import { useFind } from '../../hooks/useFind'
import type { FindTeam, FindChat } from '../../api/find'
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
import { LIVE } from '../../api/config'
import { DUR, EASE_OUT } from '../../motion/transitions'

/** How a name box was left: Enter keeps the name, Escape drops it, leaving the box keeps a typed name. */
type Finish = 'enter' | 'escape' | 'blur'

/** The projects part of the sidebar, as the old rail draws it (project_rail.js, team_find.js):
 *
 *    [Find a project]             filters the sidebar live AND searches the whole org (name/purpose/transcripts)
 *    MY SECTIONS  +               the owner's own groups (GET/PUT /api/sections): + names a new one
 *      v Clients  ...             each folds open and shut (kept on the server); ... renames or deletes the section
 *          * a project  ...       each project's own ... menu: Open, Rename, Move to section, Delete
 *      v All projects             every project in no section
 */
export function SidebarProjects({ projects, reload }: { projects: Project[]; reload?: () => void }): ReactElement {
  const snap = useSectionsStore()
  const find = useFind()
  const navigate = useNavigate()
  const location = useLocation()
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState('')
  const [allShut, setAllShut] = useState(false)
  const [reveal, setReveal] = useState<{ id: string; focus: boolean } | null>(null)
  const [fresh, setFresh] = useState('')
  // a new section the owner is making FOR a project: the project moves into it once it is made (project_rail.js addfor)
  const [pendingTeam, setPendingTeam] = useState('')
  // the project being renamed inline, and the last project error (rename/delete), shown in the sidebar
  const [renamingTeam, setRenamingTeam] = useState('')
  const [projectError, setProjectError] = useState('')
  const heads = useRef(new Map<string, HTMLElement>())
  const addButton = useRef<HTMLButtonElement>(null)

  const query = find.query
  const words = useMemo(() => findWords(query), [query])
  const finding = words.length > 0
  const grouped = useMemo(() => groupProjects(snap.doc, projects), [snap.doc, projects])
  const shown = useMemo(() => filterGrouped(grouped, words), [grouped, words])
  const nothing = finding && shown.sections.length === 0 && shown.rest.length === 0

  // the projects already shown in the sidebar, so the cross-org panel only adds what the sidebar does not hold
  const visibleIds = useMemo(() => {
    const ids = new Set<string>()
    for (const g of shown.sections) for (const p of g.projects) ids.add(p.id)
    for (const p of shown.rest) ids.add(p.id)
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
        if (forTeam) sectionsStore.move(forTeam, out.id) // the project this section was made for goes into it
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

  /* ---- the per-project menu's actions ---- */

  function finishRenamingTeam(project: Project, name: string | null, how: Finish): void {
    setRenamingTeam('')
    const clean = cleanTeamName(name)
    if (name === null || clean === '' || clean === project.name) return
    const problem = teamNameProblem(clean)
    if (problem) {
      setProjectError(problem)
      return
    }
    setProjectError('')
    if (!LIVE) {
      // no server to keep it: the list is read-only here; show nothing and let the mock stand
      reload?.()
      return
    }
    void renameTeam(project.id, clean).then(
      () => reload?.(),
      (err: unknown) => setProjectError(renameErrorWords(err)),
    )
    void how
  }

  function deleteProject(project: Project): void {
    setProjectError('')
    const ask = typeof window !== 'undefined' ? window.confirm : null
    if (ask && !ask(deleteQuestion(project.name))) return
    const after = (): void => {
      // no empty entry left in its section, then refresh the list; leave its page if it is the one open
      if (sectionOfTeam(snap.doc, project.id) !== null) sectionsStore.move(project.id, null)
      reload?.()
      if (location.pathname === `/project/${project.id}`) navigate('/')
    }
    if (!LIVE) {
      after()
      return
    }
    void hideTeam(project.id).then(
      (hidden) => {
        if (hidden) after()
        else setProjectError('That project could not be deleted.')
      },
      (err: unknown) => setProjectError(deleteErrorWords(err)),
    )
  }

  const rowProps = {
    sections: snap.doc.sections,
    sectionOf: (id: string) => sectionOfTeam(snap.doc, id),
    renamingTeam,
    onOpen: (p: Project) => navigate(`/project/${p.id}`),
    onStartRename: (p: Project) => {
      setProjectError('')
      setAdding(false)
      setRenaming('')
      setRenamingTeam(p.id)
    },
    onFinishRename: finishRenamingTeam,
    onMove: (p: Project, sectionId: string | null) => sectionsStore.move(p.id, sectionId),
    onNewSectionFor: (p: Project) => {
      setProjectError('')
      setRenaming('')
      setPendingTeam(p.id)
      setAdding(true)
    },
    onDelete: deleteProject,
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
      {adding && <NameBox initial="" label="Name of the new section" onDone={finishAdding} />}

      <p className={nothing && !showOrgPanel ? 'sb-none' : 'sr-only'} role="status">
        {finding ? foundText(shown) : ''}
      </p>

      {shown.sections.map(({ section, projects: rows }) => {
        const open = finding || !section.collapsed
        return (
          <div
            key={section.id}
            className={`sb-sec${fresh === section.id ? ' sb-sec-new' : ''}`}
            onAnimationEnd={(e) => {
              if (e.animationName === 'sb-new') setFresh('')
            }}
          >
            {renaming === section.id ? (
              <NameBox
                initial={section.name}
                label={`New name for ${section.name}`}
                onDone={(name, how) => finishRenaming(section.id, name, how)}
              />
            ) : (
              <div className="sb-secrow">
                {finding ? (
                  <div className="sb-sectoggle sb-static" tabIndex={-1} ref={register(section.id)}>
                    <Icon name="chevron" size={14} className="sb-caret" />
                    <span className="sb-secname">{section.name}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="sb-sectoggle"
                    aria-expanded={open}
                    ref={register(section.id)}
                    onClick={() => sectionsStore.toggle(section.id)}
                  >
                    <Icon name="chevron" size={14} className="sb-caret" />
                    <span className="sb-secname">{section.name}</span>
                  </button>
                )}
                <SectionMenu
                  name={section.name}
                  onRename={() => {
                    setAdding(false)
                    setRenaming(section.id)
                  }}
                  onDelete={() => deleteSection(section.id)}
                />
              </div>
            )}
            <Fold open={open}>
              {rows.length > 0 ? <Rows projects={rows} {...rowProps} /> : <p className="sb-empty">No projects in this section.</p>}
            </Fold>
          </div>
        )
      })}

      {(!finding || shown.rest.length > 0) && (
        <div className="sb-sec sb-all">
          <div className="sb-secrow">
            {finding ? (
              <div className="sb-sectoggle sb-static">
                <Icon name="chevron" size={14} className="sb-caret" />
                <span className="sb-secname">All projects</span>
              </div>
            ) : (
              <button type="button" className="sb-sectoggle" aria-expanded={!allShut} onClick={() => setAllShut((s) => !s)}>
                <Icon name="chevron" size={14} className="sb-caret" />
                <span className="sb-secname">All projects</span>
              </button>
            )}
          </div>
          <Fold open={finding || !allShut}>
            {shown.rest.length > 0 ? (
              <Rows projects={shown.rest} {...rowProps} />
            ) : (
              <p className="sb-empty">{projects.length > 0 ? 'Every project is in a section.' : 'Your projects show here.'}</p>
            )}
          </Fold>
        </div>
      )}

      {showOrgPanel && <OrgFindPanel status={find.status} error={find.error} teams={extraTeams} chats={chats} truncated={find.result?.truncated === true} onOpen={(route) => navigate(route)} />}
    </div>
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
function foundText(shown: GroupedProjects<Project>): string {
  const sections = shown.sections.length
  const projects = shown.sections.reduce((n, g) => n + g.projects.length, 0) + shown.rest.length
  if (sections === 0 && projects === 0) return 'Nothing found.'
  const parts: string[] = []
  if (sections > 0) parts.push(`${sections} ${sections === 1 ? 'section' : 'sections'}`)
  if (projects > 0) parts.push(`${projects} ${projects === 1 ? 'project' : 'projects'}`)
  return `Found ${parts.join(' and ')}.`
}

interface RowProps {
  sections: SectionEntry[]
  sectionOf: (id: string) => string | null
  renamingTeam: string
  onOpen: (p: Project) => void
  onStartRename: (p: Project) => void
  onFinishRename: (p: Project, name: string | null, how: Finish) => void
  onMove: (p: Project, sectionId: string | null) => void
  onNewSectionFor: (p: Project) => void
  onDelete: (p: Project) => void
}

function Rows({ projects, ...row }: { projects: Project[] } & RowProps): ReactElement {
  return (
    <div className="sidebar-projects">
      {projects.map((p) =>
        row.renamingTeam === p.id ? (
          <div className="projrow projrow-renaming" key={p.id}>
            <StatusDot status={p.status} />
            <NameBox
              initial={p.name}
              label={`New name for ${p.name}`}
              maxLength={TEAM_NAME_CHARS}
              onDone={(name, how) => row.onFinishRename(p, name, how)}
            />
          </div>
        ) : (
          <div className="projrow-wrap" key={p.id}>
            <NavLink to={`/project/${p.id}`} className={({ isActive }) => `projrow${isActive ? ' sel' : ''}`}>
              <StatusDot status={p.status} />
              <span className="label">{p.name}</span>
            </NavLink>
            <ProjectMenu project={p} {...row} />
          </div>
        ),
      )}
    </div>
  )
}

/** A project's own "..." menu: Open, Rename, Move to section (the sections, then No section and New section…), Delete
 *  (project_rail.js projectMenuHtml). Arrow keys move, Escape closes and returns to the button. */
function ProjectMenu({
  project,
  sections,
  sectionOf,
  onOpen,
  onStartRename,
  onMove,
  onNewSectionFor,
  onDelete,
}: { project: Project } & Omit<RowProps, 'renamingTeam' | 'onFinishRename'>): ReactElement {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const inSection = sectionOf(project.id)
  const working = project.status === 'running'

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

/** A section's body: glides open and shut. */
function Fold({ open, children }: { open: boolean; children: ReactNode }): ReactElement {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="fold"
          className="sb-fold"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: DUR.fast, ease: EASE_OUT }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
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

/** A section's "..." menu: Rename, Delete section. Arrow keys move, Escape closes and returns to the button. */
function SectionMenu({ name, onRename, onDelete }: { name: string; onRename: () => void; onDelete: () => void }): ReactElement {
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
        aria-label={`Rename or delete ${name}`}
        title="Rename or delete"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div ref={menu} id={menuId} className="sb-menu" role="menu" aria-label={`${name} options`} onKeyDown={onKeyDown}>
          <button type="button" role="menuitem" tabIndex={-1} className="sb-mi" onClick={choose(onRename)}>
            Rename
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
