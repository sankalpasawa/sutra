import '../../styles/sidebar-sections.css'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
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
} from '../../api/sections'
import type { GroupedProjects } from '../../api/sections'
import { sectionsStore, useSectionsStore } from '../../hooks/useSections'
import { DUR, EASE_OUT } from '../../motion/transitions'

/** How a name box was left: Enter keeps the name, Escape drops it, leaving the box keeps a typed name. */
type Finish = 'enter' | 'escape' | 'blur'

/** The projects part of the sidebar, as the old rail draws it (project_rail.js, team_find.js):
 *
 *    [Find a project]             filters the projects and the sections below, live, as you type (Esc clears)
 *    MY SECTIONS  +               the owner's own groups (GET/PUT /api/sections): + names a new one
 *      v Clients  ...             each folds open and shut (kept on the server); ... renames or deletes it
 *          * a project            the projects the section's `teams` holds
 *      v All projects             every project in no section
 */
export function SidebarProjects({ projects }: { projects: Project[] }): ReactElement {
  const snap = useSectionsStore()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState('')
  const [allShut, setAllShut] = useState(false)
  const [reveal, setReveal] = useState<{ id: string; focus: boolean } | null>(null)
  const [fresh, setFresh] = useState('')
  const heads = useRef(new Map<string, HTMLElement>())
  const addButton = useRef<HTMLButtonElement>(null)

  const words = useMemo(() => findWords(query), [query])
  const finding = words.length > 0
  const grouped = useMemo(() => groupProjects(snap.doc, projects), [snap.doc, projects])
  const shown = useMemo(() => filterGrouped(grouped, words), [grouped, words])
  const nothing = finding && shown.sections.length === 0 && shown.rest.length === 0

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
      return
    }
    if (snap.status === 'ready' && snap.doc.sections.length >= MAX_SECTIONS) {
      sectionsStore.report(TOO_MANY_SECTIONS)
      return
    }
    if (snap.status === 'error') void sectionsStore.reload()
    sectionsStore.dismiss()
    setRenaming('')
    setAdding(true)
  }

  function finishAdding(name: string | null, how: Finish): void {
    setAdding(false)
    // an empty name is dropped, as the old rail does
    if (name === null || cleanSectionName(name) === '') {
      if (how !== 'blur') addButton.current?.focus()
      return
    }
    void sectionsStore.add(name).then((out) => {
      if (out.ok) {
        setQuery('') // the new section is never hidden by an old search
        setFresh(out.id)
        setReveal({ id: out.id, focus: how !== 'blur' })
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

  return (
    <div className="sb-projects" aria-busy={snap.saving || undefined}>
      <div className="sb-findwrap">
        <div className="sb-find" role="search">
          <Icon name="search" size={14} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query !== '') {
                e.preventDefault()
                e.stopPropagation()
                setQuery('')
              }
            }}
            placeholder="Find a project"
            aria-label="Find a project"
            maxLength={200}
            autoComplete="off"
            spellCheck={false}
          />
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
          // while the name box is open, + closes it: keep the box from saving on its way out
          onMouseDown={(e) => {
            if (adding) e.preventDefault()
          }}
          onClick={startAdding}
        >
          <Icon name="plus" size={14} />
        </button>
      </div>

      {snap.error && (
        <div className="sb-err" role="alert">
          <span>{snap.error}</span>
          <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => sectionsStore.dismiss()}>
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

      <p className={nothing ? 'sb-none' : 'sr-only'} role="status">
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
                  // while finding, every section with a match is shown open: its head is a plain label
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
              {rows.length > 0 ? <Rows projects={rows} /> : <p className="sb-empty">No projects in this section.</p>}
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
              <Rows projects={shown.rest} />
            ) : (
              <p className="sb-empty">{projects.length > 0 ? 'Every project is in a section.' : 'Your projects show here.'}</p>
            )}
          </Fold>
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

function Rows({ projects }: { projects: Project[] }): ReactElement {
  return (
    <div className="sidebar-projects">
      {projects.map((p) => (
        <NavLink key={p.id} to={`/project/${p.id}`} className={({ isActive }) => `projrow${isActive ? ' sel' : ''}`}>
          <StatusDot status={p.status} />
          <span className="label">{p.name}</span>
        </NavLink>
      ))}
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

/** The box a section is named in. Enter keeps the name, Escape drops it, and leaving the box keeps what was typed. */
function NameBox({
  initial,
  label,
  onDone,
}: {
  initial: string
  label: string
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
        maxLength={SECTION_NAME_CHARS}
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        aria-describedby={hintId}
        placeholder="Section name"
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
