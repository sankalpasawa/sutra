import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/ui/Icon'
import type { Project } from '../../api/types'

/** The start heading's project picker (old project_pick.js, R1.8–R1.10). With no project the heading
 *  is plain "What should we make next?" and a prompt goes to the org chat; with one picked it reads
 *  "What should we make in <Project>?" and the prompt routes to that project. The underlined name
 *  opens the list: every project, "Project files and memory" (opens the picked project), and
 *  "+ New project…" (clears the pick). */
export const NEW_PROJECT = '+new'
export const PROJECT_FILES = '+files'

/** Pure: the pick as shown — the picked id while it is in the list, else '' (none / deleted since). */
export function pickOf(projects: Project[], pick: string): string {
  const id = (pick ?? '').trim()
  return id && projects.some((p) => p.id === id) ? id : ''
}

export function ProjectPicker({
  projects,
  pick,
  onPick,
  onNew,
  onFiles,
}: {
  projects: Project[]
  pick: string
  /** a project id to route to, or '' for the org (no project). */
  onPick: (id: string) => void
  onNew: () => void
  onFiles: (id: string) => void
}): ReactElement {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const id = pickOf(projects, pick)
  const current = projects.find((p) => p.id === id)

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent): void {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('click', onDoc)
    return () => document.removeEventListener('click', onDoc)
  }, [open])

  if (!current) {
    // no project picked: the plain heading (its accessible name stays exactly the prompt), with a
    // separate control beside it to route to an existing project.
    return (
      <div className="start-headwrap">
        <h1 className="bric start-heading">What should we make next?</h1>
        {projects.length > 0 && (
          <span className="pp-wrap" ref={wrapRef}>
            <button
              type="button"
              className="pp-into"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              or pick a project <Icon name="chevron" size={14} />
            </button>
            {open && (
              <Menu
                projects={projects}
                id=""
                onChoose={(v) => {
                  setOpen(false)
                  if (v === NEW_PROJECT) onNew()
                  else onPick(v)
                }}
              />
            )}
          </span>
        )}
      </div>
    )
  }

  return (
    <h1 className="bric start-heading">
      What should we make in{' '}
      <span className="pp-wrap" ref={wrapRef}>
        <button
          type="button"
          className="pp-name"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {current.name || current.id}
          <Icon name="chevron" size={16} />
        </button>
        {open && (
          <Menu
            projects={projects}
            id={id}
            onChoose={(v) => {
              setOpen(false)
              if (v === NEW_PROJECT) onNew()
              else if (v === PROJECT_FILES) onFiles(id)
              else onPick(v)
            }}
          />
        )}
      </span>
      ?
    </h1>
  )
}

function Menu({ projects, id, onChoose }: { projects: Project[]; id: string; onChoose: (value: string) => void }): ReactElement {
  return (
    <div className="pp-menu" role="menu" aria-label="Where this goes">
      {projects.map((p) => (
        <button
          key={p.id}
          type="button"
          role="menuitemradio"
          aria-checked={p.id === id}
          className={p.id === id ? 'pp-item on' : 'pp-item'}
          onClick={() => onChoose(p.id)}
        >
          {p.name || p.id}
        </button>
      ))}
      {id && (
        <button type="button" role="menuitem" className="pp-item pp-files" onClick={() => onChoose(PROJECT_FILES)}>
          Project files and memory
        </button>
      )}
      <button type="button" role="menuitem" className="pp-item pp-new" onClick={() => onChoose(NEW_PROJECT)}>
        + New project…
      </button>
    </div>
  )
}
