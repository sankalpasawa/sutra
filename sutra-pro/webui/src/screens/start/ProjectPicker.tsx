import type { KeyboardEvent, ReactElement } from 'react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../../components/ui/Icon'
import { StatusDot } from '../../components/shell/StatusDot'
import type { TeamRow } from '../../api/orgTeams'
import { agentOrgRoute } from '../../lib/routes'

/** The start heading's project picker (old project_pick.js, R1.8-R1.10; deck 02/05's project popover). A project is a TEAM: the rows are the
 *  shared team list (useTeamList), and a picked id is a team id, which is what POST /api/say?dept= takes. With no project the heading is plain
 *  and a prompt goes to the org chat; with one picked the heading names it ("What should we make in <Project>?") and the prompt routes to that
 *  project. The underlined name (or "or pick a project") opens the menu:
 *
 *    Find a project   a box that filters the rows as you type
 *    RECENT           the projects picked lately (at most five, `recent`, newest first)
 *    the rest         up to MENU_ROWS of the others, then "All N projects" (Agent Org, where every one is listed)
 *    + extras         "Project files and memory" (opens the picked project), "No project" (back to the org chat), "New project" (opens New project)
 *
 *  Every row carries the dot the sidebar draws for the team (StatusDot). Keyboard: ArrowDown/ArrowUp walk the box and the rows, Home/End jump,
 *  Enter takes the row in focus, Escape closes the menu and returns focus to the control that opened it. */
export const NEW_PROJECT = '+new'
export const PROJECT_FILES = '+files'
export const NO_PROJECT = '+none'
/** The rows of the "other projects" group before "All N projects" takes over, and of a search before it asks for a narrower one. */
export const MENU_ROWS = 8
export const FIND_ROWS = 12
/** The two wordings of the heading: "make" is Combined and Calm, "build" is Asha's. */
export type Headline = 'make' | 'build'

/** Pure: the pick as shown — the picked id while it is in the list, else '' (none / deleted since). */
export function pickOf(teams: TeamRow[], pick: string): string {
  const id = (pick ?? '').trim()
  return id && teams.some((t) => t.id === id) ? id : ''
}

/** Pure: the rows of the menu for what is typed. With nothing typed: the recent projects that still exist (in the order given), then the others
 *  up to MENU_ROWS. Typed: every team whose name or id contains the words (case folded), up to FIND_ROWS. `more` is how many matched or remained
 *  beyond the rows shown. */
export function menuRows(
  teams: TeamRow[],
  recent: readonly string[],
  find: string,
): { recent: TeamRow[]; rest: TeamRow[]; more: number } {
  const q = find.trim().toLowerCase()
  if (q) {
    const hits = teams.filter((t) => `${t.name} ${t.id}`.toLowerCase().includes(q))
    return { recent: [], rest: hits.slice(0, FIND_ROWS), more: Math.max(0, hits.length - FIND_ROWS) }
  }
  const byId = new Map(teams.map((t) => [t.id, t]))
  const near = recent.map((id) => byId.get(id)).filter((t): t is TeamRow => t !== undefined)
  const seen = new Set(near.map((t) => t.id))
  const others = teams.filter((t) => !seen.has(t.id))
  return { recent: near, rest: others.slice(0, MENU_ROWS), more: Math.max(0, others.length - MENU_ROWS) }
}

export function ProjectPicker({
  teams,
  pick,
  recent = [],
  headline = 'make',
  onPick,
  onNew,
  onFiles,
}: {
  teams: TeamRow[]
  pick: string
  /** The team ids picked lately, newest first. */
  recent?: readonly string[]
  headline?: Headline
  /** a team id to route to, or '' for the org (no project). */
  onPick: (id: string) => void
  /** "New project": the caller opens the New project form. */
  onNew: () => void
  onFiles: (id: string) => void
}): ReactElement {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const id = pickOf(teams, pick)
  const current = teams.find((t) => t.id === id)

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent): void {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('click', onDoc)
    return () => document.removeEventListener('click', onDoc)
  }, [open])

  const close = (): void => {
    setOpen(false)
    triggerRef.current?.focus()
  }
  const choose = (v: string): void => {
    setOpen(false)
    if (v === NEW_PROJECT) onNew()
    else if (v === PROJECT_FILES) onFiles(id)
    else if (v === NO_PROJECT) onPick('')
    else onPick(v)
  }
  const menu = open ? <Menu teams={teams} recent={recent} id={id} onChoose={choose} onClose={close} /> : null

  if (!current) {
    // no project picked: the plain heading (its accessible name stays exactly the prompt), with a
    // separate control beside it to route to an existing project.
    return (
      <div className="start-headwrap">
        <h1 className="bric start-heading">{headline === 'build' ? 'What are we building today?' : 'What should we make next?'}</h1>
        {teams.length > 0 && (
          <span className="pp-wrap" ref={wrapRef}>
            <button
              type="button"
              className="pp-into"
              ref={triggerRef}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              or pick a project <Icon name="chevron" size={14} />
            </button>
            {menu}
          </span>
        )}
      </div>
    )
  }

  const name = (
    <span className="pp-wrap" ref={wrapRef}>
      <button
        type="button"
        className="pp-name"
        ref={triggerRef}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {current.name || current.id}
        <Icon name="chevron" size={16} />
      </button>
      {menu}
    </span>
  )

  return headline === 'build' ? (
    <h1 className="bric start-heading">
      What are we building in {name} today?
    </h1>
  ) : (
    <h1 className="bric start-heading">
      What should we make in {name}?
    </h1>
  )
}

function Menu({
  teams,
  recent,
  id,
  onChoose,
  onClose,
}: {
  teams: TeamRow[]
  recent: readonly string[]
  id: string
  onChoose: (value: string) => void
  onClose: () => void
}): ReactElement {
  const [find, setFind] = useState('')
  const box = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const rows = useMemo(() => menuRows(teams, recent, find), [teams, recent, find])
  const searching = find.trim() !== ''
  const shown = rows.recent.length + rows.rest.length

  useEffect(() => box.current?.focus(), [])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    // the box first, then every row, in the order they are drawn
    const stops = Array.from(menu.current?.querySelectorAll<HTMLElement>('input.pp-find, [role="menuitem"], [role="menuitemradio"]') ?? [])
    const at = stops.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      stops[(at + step + stops.length) % stops.length]?.focus()
    } else if ((e.key === 'Home' || e.key === 'End') && at > 0) {
      e.preventDefault()
      stops[e.key === 'Home' ? 0 : stops.length - 1]?.focus()
    } else if (e.key === 'Tab') {
      onClose()
    }
  }

  const row = (t: TeamRow): ReactElement => (
    <button
      key={t.id}
      type="button"
      role="menuitemradio"
      aria-checked={t.id === id}
      className={t.id === id ? 'pp-item on' : 'pp-item'}
      aria-description={t.word}
      onClick={() => onChoose(t.id)}
    >
      <span className="pp-dot" aria-hidden="true">
        <StatusDot tone={t.tone} word={t.word} still={t.quietS !== undefined} />
      </span>
      <span className="pp-label">{t.name || t.id}</span>
    </button>
  )

  return (
    <div className="pp-menu" role="menu" aria-label="Where this goes" onKeyDown={onKeyDown} ref={menu}>
      <input
        ref={box}
        className="pp-find"
        type="search"
        value={find}
        placeholder="Find a project"
        aria-label="Find a project"
        autoComplete="off"
        onChange={(e) => setFind(e.target.value)}
      />
      {rows.recent.length > 0 && (
        <div role="group" aria-labelledby={`${labelId}-recent`}>
          <div className="pp-group" id={`${labelId}-recent`}>
            Recent
          </div>
          {rows.recent.map(row)}
        </div>
      )}
      {rows.rest.length > 0 && (
        <div role="group" aria-labelledby={`${labelId}-rest`}>
          {(rows.recent.length > 0 || searching) && (
            <div className="pp-group" id={`${labelId}-rest`}>
              {searching ? 'Matches' : 'Projects'}
            </div>
          )}
          {rows.rest.map(row)}
        </div>
      )}
      {searching && shown === 0 && <p className="pp-none">No project matches "{find.trim()}".</p>}
      {rows.more > 0 && (
        <Link to={agentOrgRoute()} role="menuitem" className="pp-item pp-all">
          {searching ? `${rows.more} more matches. All ${teams.length} projects` : `All ${teams.length} projects`}
        </Link>
      )}
      {id && (
        <button type="button" role="menuitem" className="pp-item pp-files" onClick={() => onChoose(PROJECT_FILES)}>
          Project files and memory
        </button>
      )}
      {id && (
        <button type="button" role="menuitem" className="pp-item pp-none-pick" onClick={() => onChoose(NO_PROJECT)}>
          No project, let Sutra plan it
        </button>
      )}
      <button type="button" role="menuitem" className="pp-item pp-new" onClick={() => onChoose(NEW_PROJECT)}>
        <Icon name="plus" size={14} /> New project
      </button>
    </div>
  )
}
