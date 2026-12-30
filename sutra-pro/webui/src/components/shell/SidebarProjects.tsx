import { useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, ReactElement, ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Button, IconButton } from '../ui/Button'
import { Fold } from '../ui/Fold'
import { Icon } from '../ui/Icon'
import { Mark } from '../ui/Mark'
import { Menu } from '../ui/Menu'
import type { MenuEntry } from '../ui/Menu'
import { Popover } from '../ui/Popover'
import { Kbd } from '../ui/controls'
import { DeleteProject, NameBox } from './projectParts'
import { isOpen, tailOf } from './projectRows'
import type { ProjectRow } from './projectRows'
import { teamState } from './teamState'
import { MAX_SECTIONS, TOO_MANY_SECTIONS, cleanSectionName, groupProjects, isArchivedOnItsOwn, sectionOfTeam } from '../../api/sections'
import type { SectionEntry } from '../../api/sections'
import { sectionsStore, useSectionsStore } from '../../hooks/useSections'
import type { TeamRow } from '../../api/orgTeams'
import type { TeamListStatus } from '../../hooks/useTeamList'
import { TEAM_NAME_CHARS, cleanTeamName, renameErrorWords, renameTeam, teamNameProblem } from '../../api/teams'
import { teamRoute } from '../../lib/routes'

/** The group of the projects in no section, and the place that archives what is dropped on it. */
const LOOSE = 'loose'
const ARCHIVED = 'archived'
/** What a dragged project row carries: its team id. */
const DRAG_TYPE = 'application/x-sutra-project'
const COUNT = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
const projects = (n: number): string => `${n} ${n === 1 ? 'project' : 'projects'}`

/** The owner's projects. A "project" is a TEAM (a department, page `/team/<id>`): the rows come from the one shared team list, so rename,
 *  delete and the owner's sections (GET/PUT /api/sections) all speak team ids.
 *
 *    Studio            3    a section: press its name to fold it, "..." to rename, archive or delete it
 *      a project      ...   Open, Rename, Move to a section, Archive, Delete
 *    No section        4    the projects of several teams (`plans`, page `/project/<id>`: the server has no way to file, rename or archive one; their teams
 *                           stand inside of them, projectRows.ts), then every project in no section, newest first, every row (D724)
 *    + New section
 *    Archived          2    opens a list: each one can be opened, brought back or deleted
 *
 *  A section is open or folded as the owner left it. A page that is open is always shown: its section opens for this visit, with nothing saved. */
export function SidebarProjects({ teams, plans = [], teamsStatus, reload }: { teams: TeamRow[]; plans?: ReadonlyArray<ProjectRow>; teamsStatus: TeamListStatus; reload?: () => void }): ReactElement {
  const snap = useSectionsStore()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  // which name box is open: 'new', a section's id or a project's id; and the name in it that was refused
  const [naming, setNaming] = useState('')
  const [typed, setTyped] = useState('')
  // the row the keyboard goes back to when its box closes, or goes on to when its own row is gone
  const backTo = useRef('')
  // a new section made FOR a project: the project moves into it once it is made
  const [newFor, setNewFor] = useState('')
  const [deleting, setDeleting] = useState<TeamRow | null>(null)
  const [problem, setProblem] = useState('')
  // folds of this visit only: a section opened to show the open page, or "No section" folded away
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set())
  const [looseFolded, setLooseFolded] = useState(false)
  const [dragId, setDragId] = useState('')
  const [dragOver, setDragOver] = useState('')

  const grouped = useMemo(() => groupProjects(snap.doc, teams), [snap.doc, teams])
  const archivedCount = grouped.archivedProjects.length + grouped.archivedSections.reduce((n, g) => n + g.projects.length, 0)
  const show = (id: string | null): void => (id === null ? setLooseFolded(false) : setShown((prev) => (prev.has(id) ? prev : new Set(prev).add(id))))
  const allNames = [...teams, ...plans].map((t) => t.name)
  const label = (name: string): ReactElement => {
    const tail = tailOf(name, allNames)
    return tail ? (
      <span className="label cut">
        <span>{name.slice(0, -tail.length)}</span>
        {tail}
      </span>
    ) : (
      <span className="label">{name}</span>
    )
  }

  const nameIt = (id: string, refused = ''): void => {
    setTyped(refused)
    setNaming(id)
  }
  const named = (id: string, byKey: boolean): void => {
    setNaming('')
    if (byKey) backTo.current = id
  }
  const takeFocus = (id: string) => (el: HTMLElement | null): void => {
    if (!el || backTo.current !== id) return
    backTo.current = ''
    el.focus()
  }

  // the section of the page that is open is shown on arrival and when the project is filed elsewhere; the owner's own fold after that stays
  const openId = /^\/team\/([^/]+)/.exec(pathname)?.[1]
  const openSection = openId && snap.status === 'ready' && teamsStatus === 'ready' ? sectionOfTeam(snap.doc, decodeURIComponent(openId)) : undefined
  useEffect(() => {
    if (openSection !== undefined) show(openSection)
  }, [openSection])

  function startNew(forTeam = ''): void {
    if (snap.status === 'ready' && snap.doc.sections.length >= MAX_SECTIONS) return sectionsStore.report(TOO_MANY_SECTIONS)
    if (snap.status === 'error') void sectionsStore.reload()
    sectionsStore.dismiss()
    setNewFor(forTeam)
    nameIt('new')
  }
  function finishNew(name: string | null, byKey: boolean): void {
    named('new', byKey)
    if (name === null || cleanSectionName(name) === '') return
    void sectionsStore.add(name).then((out) => {
      if (!out.ok) return
      if (byKey) backTo.current = out.id
      show(out.id)
      if (newFor) sectionsStore.move(newFor, out.id)
    })
  }
  function finishRename(team: TeamRow, name: string | null, byKey: boolean): void {
    named(team.id, byKey)
    setProblem('')
    const clean = cleanTeamName(name)
    if (name === null || clean === '' || clean === team.name) return
    // a refused name stays in the box, unless the owner has gone on to something else
    const refused = (why: string): void => {
      setProblem(why)
      if (byKey) nameIt(team.id, clean)
    }
    const wrong = teamNameProblem(clean)
    if (wrong) return refused(wrong)
    void renameTeam(team.id, clean).then(
      () => reload?.(),
      (err: unknown) => refused(renameErrorWords(err)),
    )
  }

  function fold(section: SectionEntry): void {
    const open = !section.collapsed || shown.has(section.id)
    setShown((prev) => new Set([...prev].filter((id) => id !== section.id)))
    // one opened for this visit only is folded without a save
    if (open === !section.collapsed) sectionsStore.toggle(section.id)
  }

  /* ---- moving and archiving: each one can be taken back for ten seconds (the line stands in Sidebar) ---- */
  /** The line the keyboard goes on to when a project or a section goes: the next one of its kind, else the last line before it. */
  function after(id: string): string {
    const heads = [...grouped.sections.map(({ section: s }) => s.id), LOOSE]
    if (heads.includes(id)) return heads[heads.indexOf(id) + 1]
    const lines = [...grouped.sections.flatMap(({ section: s, projects: of }) => [s.id, ...of.map((t) => t.id)]), LOOSE, ...grouped.rest.map((t) => t.id)]
    const at = lines.indexOf(id)
    return lines[at + 1] ?? lines[at - 1]
  }
  function move(t: TeamRow, sectionId: string | null): void {
    const where = snap.doc.sections.find((s) => s.id === sectionId)?.name
    if (sectionOfTeam(snap.doc, t.id) !== sectionId) backTo.current = t.id
    sectionsStore.move(t.id, sectionId, where ? `${t.name} is in ${where}.` : `${t.name} is in no section.`)
    show(sectionId)
  }
  function archive(t: TeamRow): void {
    backTo.current = after(t.id)
    sectionsStore.archiveTeam(t.id, `${t.name} is in the archive.`)
  }
  function bringBack(t: TeamRow): void {
    const label = `${t.name} is back.`
    if (isArchivedOnItsOwn(snap.doc, t.id)) sectionsStore.unarchiveTeam(t.id, label)
    else sectionsStore.move(t.id, null, label) // it sat in an archived section: leaving it is the same move
  }

  /** The handlers of one place a project can be dropped on: `key` marks it while a project is over it. */
  function drop(key: string, onProject: (t: TeamRow) => void) {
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
        const id = e.dataTransfer?.getData(DRAG_TYPE) || dragId
        setDragId('')
        setDragOver('')
        const team = teams.find((t) => t.id === id)
        if (team) onProject(team)
      },
    }
  }

  function row(t: TeamRow): ReactElement {
    if (naming === t.id) return <NameBox key={t.id} initial={typed || t.name} label={`New name for ${t.name}`} maxLength={TEAM_NAME_CHARS} onDone={(name, byKey) => finishRename(t, name, byKey)} />
    const at = sectionOfTeam(snap.doc, t.id)
    const busy = t.tone === 'making' ? 'It is at work. Stop it first.' : undefined
    const items: MenuEntry[] = [
      { label: 'Open', icon: 'open', to: teamRoute(t.id) },
      { label: 'Rename', icon: 'pen', end: <Kbd>F2</Kbd>, onPick: () => nameIt(t.id) },
      {
        label: 'Move to a section',
        icon: 'folder',
        itemsLabel: 'Move to a section',
        items: [
          ...grouped.sections.map(({ section: s }) => ({ label: s.name, on: at === s.id, onPick: () => move(t, s.id) })),
          { label: 'No section', on: at === null, onPick: () => move(t, null) },
          '-',
          { label: 'New section…', icon: 'plus', onPick: () => startNew(t.id) },
        ],
      },
      '-',
      { label: 'Archive', icon: 'archive', off: busy, onPick: () => archive(t) },
      { label: 'Delete…', icon: 'trash', bad: true, off: busy, onPick: () => setDeleting(t) },
    ]
    return (
      <div
        key={t.id}
        className="sb-line"
        draggable
        onDragStart={(e) => {
          e.dataTransfer?.setData(DRAG_TYPE, t.id) // Firefox starts no drag without data
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
          setDragId(t.id)
        }}
        onDragEnd={() => {
          setDragId('')
          setDragOver('')
        }}
      >
        <NavLink ref={takeFocus(t.id)} to={teamRoute(t.id)} draggable={false} title={`${t.name}: ${t.word}`} className={({ isActive }) => `projrow${isActive ? ' active' : ''}`} onKeyDown={(e) => e.key === 'F2' && nameIt(t.id)}>
          <Mark state={teamState(t)} size={14} label={t.word} />
          {label(t.name)}
        </NavLink>
        <Menu label={`${t.name} options`} width={236} side items={items} trigger={(p) => <IconButton small icon="more" label={`More for ${t.name}`} {...p} />} />
      </div>
    )
  }

  const plan = (p: ProjectRow): ReactElement => (
    <div key={p.id} className="sb-line">
      <NavLink to={p.to} title={`${p.name}: ${p.word}`} className={`projrow${isOpen(p, pathname) ? ' active' : ''}`}>
        <Mark state={p.state} size={14} label={p.word} />
        {label(p.name)}
      </NavLink>
    </div>
  )

  function group(key: string, name: string, rows: ReadonlyArray<ReactElement>, open: boolean, onFold: () => void, onProject: (t: TeamRow) => void, more?: ReactNode, onRename?: () => void): ReactElement {
    return (
      <div key={key} className={`sb-sec${dragOver === key ? ' over' : ''}`} {...drop(key, onProject)}>
        <div className="sb-head">
          <button ref={takeFocus(key)} type="button" aria-expanded={open} title={onRename ? 'Press to fold. Press twice to rename.' : 'Press to fold.'} onClick={onFold} onDoubleClick={onRename}>
            <span className="k-ell">{name}</span>
            <Icon name="down" size={12} />
          </button>
          <span className="n k-num" aria-label={projects(rows.length)}>
            {rows.length}
          </span>
          {more}
        </div>
        <Fold open={open}>{rows.length > 0 ? rows : <p className="sb-note">Drag projects here</p>}</Fold>
      </div>
    )
  }

  function section({ section: s, projects: rows }: { section: SectionEntry; projects: TeamRow[] }): ReactElement {
    if (naming === s.id)
      return (
        <NameBox
          key={s.id}
          initial={s.name}
          label={`New name for ${s.name}`}
          onDone={(name, byKey) => {
            named(s.id, byKey)
            if (name !== null && cleanSectionName(name) !== '') sectionsStore.rename(s.id, name)
          }}
        />
      )
    const busy = rows.filter((t) => t.tone === 'making' || t.tone === 'needs').length
    const items: MenuEntry[] = [
      { label: 'Rename', icon: 'pen', onPick: () => nameIt(s.id) },
      { label: 'New project in it', icon: 'plus', to: `/?section=${s.id}` },
      '-',
      {
        label: rows.length ? `Archive its ${projects(rows.length)}` : 'Archive',
        icon: 'archive',
        off: busy ? `${COUNT[busy] ?? busy} of them ${busy === 1 ? 'is' : 'are'} at work or ${busy === 1 ? 'needs' : 'need'} you` : undefined,
        onPick: () => {
          backTo.current = after(s.id)
          sectionsStore.archiveSection(s.id, `${s.name} is in the archive.`)
        },
      },
      {
        label: 'Delete the section',
        sub: 'Its projects go to “No section”',
        icon: 'trash',
        bad: true,
        onPick: () => {
          backTo.current = after(s.id)
          sectionsStore.remove(s.id, `${s.name} is deleted.${rows.length ? ` ${rows.length === 1 ? 'Its project is' : `Its ${projects(rows.length)} are`} in no section.` : ''}`)
        },
      },
    ]
    return group(
      s.id,
      s.name,
      rows.map(row),
      !s.collapsed || shown.has(s.id),
      () => fold(s),
      (t) => move(t, s.id),
      <Menu label={`${s.name} options`} width={260} side items={items} trigger={(p) => <IconButton small icon="more" label={`More for section ${s.name}`} {...p} />} />,
      () => nameIt(s.id),
    )
  }

  /** One line of the archive: a project or a whole section, and the way back. */
  const kept = (id: string, name: ReactNode, sub: string, end: ReactNode): ReactElement => (
    <div key={id} className="sb-arch">
      <div className="k-gr">
        <div className="k-ell">{name}</div>
        <div className="k-t12 k-m k-ell">{sub}</div>
      </div>
      {end}
    </div>
  )
  const keptProject = (t: TeamRow, close: () => void): ReactElement =>
    kept(
      t.id,
      <Link className="k-lk" to={teamRoute(t.id)} title={`Open ${t.name}`} onClick={close}>
        {t.name}
      </Link>,
      t.purpose || t.word,
      <>
        <Button aria-label={`Bring back ${t.name}`} onClick={() => bringBack(t)}>
          Bring back
        </Button>
        <IconButton icon="trash" size={14} label={`Delete ${t.name}`} onClick={() => setDeleting(t)} />
      </>,
    )

  const wrong = problem || snap.error
  return (
    <div className="sb-projects" aria-busy={snap.saving || undefined}>
      {wrong && (
        <div className="sb-err" role="alert">
          <span className="k-gr">{wrong}</span>
          <IconButton small icon="x" label="Dismiss" onClick={() => (problem ? setProblem('') : sectionsStore.dismiss())} />
        </div>
      )}
      {(snap.status === 'error' || teamsStatus === 'error') && (
        <p className="sb-note">
          Your {teamsStatus === 'error' ? 'projects' : 'sections'} could not be loaded.{' '}
          <button type="button" className="k-lk blue" onClick={() => (teamsStatus === 'error' ? reload?.() : void sectionsStore.reload())}>
            Try again
          </button>
        </p>
      )}

      {teamsStatus === 'loading' && (
        <div role="status" aria-label="Your projects are being read" className="sb-wait">
          {[62, 48, 70, 55].map((w) => (
            <span key={w} className="k-sk" style={{ width: `${w}%` }} />
          ))}
        </div>
      )}
      {grouped.sections.map(section)}
      {teamsStatus === 'ready' && teams.length + plans.length === 0 && <p className="sb-note">Your projects come here.</p>}
      {(grouped.rest.length + plans.length > 0 || dragId !== '') &&
        group(LOOSE, grouped.sections.length ? 'No section' : 'Projects', [...plans.map(plan), ...grouped.rest.map(row)], !looseFolded, () => setLooseFolded((on) => !on), (t) => move(t, null))}

      <div className="sb-tail">
        {naming === 'new' ? (
          <NameBox initial="" label="Name of the new section" then="Then drag projects into it." onDone={finishNew} />
        ) : (
          <button type="button" className="navrow quiet" onClick={() => startNew()}>
            <Icon name="plus" size={14} />
            <span className="label">New section</span>
          </button>
        )}
        {(archivedCount > 0 || grouped.archivedSections.length > 0 || dragId !== '') && (
          <div className={dragOver === ARCHIVED ? 'over' : undefined} {...drop(ARCHIVED, archive)}>
            <Popover
              label="Archived projects"
              width={380}
              side
              trigger={(p) => (
                <button type="button" className="navrow quiet" {...p}>
                  <Icon name="archive" size={14} />
                  <span className="label">Archived</span>
                  <span className="n k-num">{archivedCount}</span>
                </button>
              )}
            >
              {(close) => (
                <>
                  <div className="k-grp">
                    <span className="k-gr">Archived projects</span>
                    <span className="n k-num">{archivedCount}</span>
                  </div>
                  {grouped.archivedProjects.map((t) => keptProject(t, close))}
                  {grouped.archivedSections.map(({ section: s, projects: rows }) => (
                    <div key={s.id} role="group" aria-label={`Section ${s.name}`} className="sb-arch-sec">
                      {kept(
                        s.id,
                        s.name,
                        rows.length ? `a section with ${projects(rows.length)}` : 'an empty section',
                        <Button aria-label={`Bring back ${s.name}`} onClick={() => sectionsStore.unarchiveSection(s.id, `${s.name} is back.`)}>
                          Bring back
                        </Button>,
                      )}
                      {rows.map((t) => keptProject(t, close))}
                    </div>
                  ))}
                </>
              )}
            </Popover>
          </div>
        )}
      </div>

      {deleting && (
        <DeleteProject
          team={deleting}
          onClose={() => setDeleting(null)}
          onGone={() => {
            setDeleting(null)
            // no empty entry is left in its section; its page is left when it is the open one
            if (sectionOfTeam(snap.doc, deleting.id) !== null || isArchivedOnItsOwn(snap.doc, deleting.id)) sectionsStore.move(deleting.id, null)
            reload?.()
            if (pathname === teamRoute(deleting.id)) navigate('/')
          }}
        />
      )}
    </div>
  )
}
