import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { Note } from '../../api/vault'
import { Icon } from '../../components/ui/Icon'
import { GroupHead } from '../../components/ui/lists'
import { useDisclosureSet, useTreeNav } from '../../hooks/useDisclosure'
import type { DisclosureSet } from '../../hooks/useDisclosure'
import type { Branch, VaultMap } from '../../lib/vaultMap'

/** A long shelf shows this many of its notes, and as many more with each press. */
export const AT_ONCE = 50

interface Shared {
  set: DisclosureSet
  picked: string
  onOpen: (path: string) => void
}
const deep = (level: number): CSSProperties => ({ '--deep': level }) as CSSProperties

function Lines({ kids, level, s }: { kids: Branch[]; level: number; s: Shared }): ReactElement {
  const [more, setMore] = useState(AT_ONCE)
  // the open note is always among those that are shown
  const shown = Math.max(more, kids.findIndex((k) => k.key === s.picked) + 1)
  return (
    <>
      {kids.slice(0, shown).map((k) => (
        <Line key={k.key} b={k} level={level} s={s} />
      ))}
      {kids.length > shown && (
        <button type="button" role="treeitem" aria-level={level} className="vt-row more" style={deep(level)} onClick={() => setMore(shown + AT_ONCE)}>
          <span className="k-gr k-ell">{`Show ${Math.min(AT_ONCE, kids.length - shown)} more`}</span>
          <span className="n k-num">{(kids.length - shown).toLocaleString('en-US')}</span>
        </button>
      )}
    </>
  )
}

function NoteLine({ b, note, level, s }: { b: Branch; note: Note; level: number; s: Shared }): ReactElement {
  const on = note.path === s.picked, row = useRef<HTMLButtonElement>(null)
  // a note that was opened from elsewhere may stand far down the tree
  useEffect(() => {
    if (on) row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [on])
  return (
    <button ref={row} type="button" role="treeitem" aria-level={level} aria-current={on || undefined} aria-disabled={note.gone || undefined} className={`vt-row note${on ? ' on' : ''}${note.gone ? ' gone' : ''}`} style={deep(level)} title={note.gone ? `${b.name}: the run lists it, but it is no longer on the disk` : b.name} onClick={() => !note.gone && s.onOpen(note.path)}>
      <span className="k-gr k-ell">{b.name}</span>
    </button>
  )
}

function Line({ b, level, s }: { b: Branch; level: number; s: Shared }): ReactElement {
  if (b.note) return <NoteLine b={b} note={b.note} level={level} s={s} />
  const open = s.set.isOpen(b.key)
  return (
    <>
      <button type="button" role="treeitem" aria-level={level} aria-expanded={open} className={`vt-row${level === 1 ? ' top' : ''}${b.gone ? ' gone' : ''}`} style={deep(level)} title={b.about ?? b.name} onClick={() => s.set.toggle(b.key)}>
        <Icon name={open ? 'down' : 'right'} size={14} />
        <span className="k-gr k-ell">{b.name}</span>
        {!b.gone && <span className="n k-num">{b.n.toLocaleString('en-US')}</span>}
      </button>
      {open && (
        <div role="group" aria-label={b.name}>
          <Lines kids={b.kids} level={level + 1} s={s} />
        </div>
      )}
    </>
  )
}

/** Every note by the project and the run it was written in, then what belongs to no project. All of it is closed at first; the note that is open
 *  opens the lines above it, once, and what you open and close yourself is left alone. */
export function TreePane({ map, picked, onOpen }: { map: VaultMap; picked: string; onOpen: (path: string) => void }): ReactElement {
  const set = useDisclosureSet(), box = useRef<HTMLDivElement>(null)
  useTreeNav(box)
  const above = map.at.get(picked)?.above, { reveal } = set
  const way = above?.join('\n') ?? ''
  useEffect(() => {
    if (way) reveal(way.split('\n'))
  }, [way, picked, reveal])
  const s: Shared = { set, picked, onOpen }, any = [...map.projects, ...map.others].some((b) => set.isOpen(b.key))
  return (
    <div ref={box} role="tree" aria-label="Every note" className="vt-tree">
      <Lines kids={map.projects} level={1} s={s} />
      {map.others.length > 0 && (
        <div role="group" aria-label="Outside projects" className="vt-others">
          <GroupHead>Outside projects</GroupHead>
          <Lines kids={map.others} level={1} s={s} />
        </div>
      )}
      {map.cut && <p className="vt-say">There are more notes than this. Only the newest are listed; the search finds the same ones.</p>}
      {any && (
        <button type="button" className="vt-row more" onClick={set.collapseAll}>
          Close all of them
        </button>
      )}
    </div>
  )
}
