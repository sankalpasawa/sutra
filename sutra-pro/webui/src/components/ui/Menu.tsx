import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { motion } from 'framer-motion'
import type { MotionStyle } from 'framer-motion'
import { Link } from 'react-router-dom'
import type { FaceKind } from '../../lib/faces'
import { Face } from './Face'
import { useEnter } from '../../motion/transitions'
import { FOCUSABLE } from './focusable'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { Mark } from './Mark'
import type { State } from './Mark'
import { Popover } from './Popover'
import type { TriggerProps } from './Popover'

export interface MenuItem {
  label: ReactNode
  /** One quiet line under it. */
  sub?: ReactNode
  icon?: IconName
  mark?: State
  /** Someone of the team, with their number when they are a builder. */
  face?: { kind: FaceKind; no?: number }
  /** It takes something away. */
  bad?: boolean
  /** One of a few, and whether it is the chosen one (a check stands at its end). */
  on?: boolean
  end?: ReactNode
  /** Why it cannot be used now: it takes the place of the quiet line. */
  off?: string
  /** It is there to be read, and nothing can be done with it. */
  still?: boolean
  to?: string
  /** A file that the server sends: it is saved, and the page stays. */
  href?: string
  onPick?: () => void
  /** A second menu, beside this one. */
  items?: ReadonlyArray<Entry>
  /** The name of the second menu. */
  itemsLabel?: string
}
/** `'-'` is a line between two groups; a string is the head of a group; `{ node }` is something of its own (two selects, a switch); null and
 *  false are left out. */
export type MenuEntry = MenuItem | { node: ReactNode } | '-' | string
type Entry = MenuEntry | null | false

/** The items of one menu, in the box its parent drew. */
function Items({ items, close, back }: { items: ReadonlyArray<Entry>; close: (back?: boolean) => void; back?: () => void }): ReactElement {
  const list = useRef<HTMLDivElement>(null)
  const [second, setSecond] = useState(-1)
  // opened with the keys, the second menu takes the focus: its chosen entry, else its first one
  const [entered, setEntered] = useState(0)
  const enter = (i: number): void => {
    setSecond(i)
    setEntered((n) => n + 1)
  }
  useEffect(() => {
    if (entered) (list.current?.querySelector<HTMLElement>(':scope .k-mn .k-mi[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>(':scope .k-mn .k-mi:not([aria-disabled="true"])'))?.focus({ preventScroll: true })
  }, [entered])

  const mine = (): HTMLElement[] => Array.from(list.current?.querySelectorAll<HTMLElement>(':scope > .k-mi:not([aria-disabled="true"])') ?? [])
  const keys = (e: KeyboardEvent): void => {
    const now = document.activeElement as HTMLElement
    const own = now.closest('.k-mn-own') !== null // a select or a switch of the menu keeps its own keys
    if (e.key === 'Tab') {
      // the items are one stop, then comes each control the menu has beside them; past the last one the page goes on after the button
      e.stopPropagation()
      const all = Array.from(list.current?.querySelectorAll<HTMLElement>(':scope > .k-mn-own') ?? []).flatMap((n) => Array.from(n.querySelectorAll<HTMLElement>(FOCUSABLE)))
      const to = all.indexOf(now) + (e.shiftKey ? -1 : 1)
      const next = own && to < 0 ? mine()[0] : all[to]
      if (next || e.shiftKey) e.preventDefault()
      if (next) next.focus()
      else close(true)
    } else if (own && e.key !== 'Escape') return
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault()
      e.stopPropagation()
      const all = mine()
      const to = e.key === 'Home' ? 0 : e.key === 'End' ? -1 : all.indexOf(now) + (e.key === 'ArrowDown' ? 1 : -1)
      all[(to + all.length) % all.length]?.focus()
    } else if (e.key === 'ArrowRight') {
      const at = now.dataset.second
      if (!at) return
      e.preventDefault()
      enter(Number(at))
    } else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && back) {
      e.stopPropagation()
      back()
    }
  }

  const one = (x: MenuItem, i: number): ReactElement => {
    const small = x.off ?? x.sub
    const inner = (
      <>
        {x.face ? <Face {...x.face} size={22} /> : x.mark ? <Mark state={x.mark} size={14} /> : x.icon ? <Icon name={x.icon} size={16} /> : null}
        <span className="k-gr">
          {x.label}
          {small && <small>{small}</small>}
        </span>
        {x.end}
        {x.on && <Icon name="check" size={16} />}
        {x.items && <Icon name="right" size={14} />}
      </>
    )
    const cls = `k-mi${x.bad ? ' bad' : ''}${x.still ? ' still' : ''}${second === i ? ' on' : ''}`
    if (x.to !== undefined && !x.off)
      return (
        <Link key={i} to={x.to} role="menuitem" className={cls} onClick={() => close()} onPointerEnter={() => setSecond(-1)}>
          {inner}
        </Link>
      )
    if (x.href !== undefined && !x.off)
      return (
        <a key={i} href={x.href} download="" role="menuitem" className={cls} onClick={() => close()} onPointerEnter={() => setSecond(-1)}>
          {inner}
        </a>
      )
    return (
      <button
        key={i}
        type="button"
        role={x.on === undefined ? 'menuitem' : 'menuitemradio'}
        aria-checked={x.on}
        aria-disabled={x.off || x.still ? true : undefined}
        aria-haspopup={x.items ? 'menu' : undefined}
        aria-expanded={x.items ? second === i : undefined}
        data-second={x.items && !x.off ? i : undefined}
        className={cls}
        onPointerEnter={() => setSecond(x.items && !x.off ? i : -1)}
        onClick={(e) => {
          if (x.off || x.still) return
          if (x.items) return e.detail === 0 ? enter(i) : setSecond(i)
          close(true)
          x.onPick?.()
        }}
      >
        {inner}
      </button>
    )
  }

  const next = items[second]
  return (
    <div ref={list} className="k-mn-in" onKeyDown={keys}>
      {items.map((x, i) =>
        x === null || x === false ? null : x === '-' ? (
          <hr key={i} />
        ) : typeof x === 'string' ? (
          <div key={i} className="k-grp">
            {x}
          </div>
        ) : 'node' in x ? (
          <div key={i} className="k-mn-own">
            {x.node}
          </div>
        ) : (
          one(x, i)
        ),
      )}
      {next && typeof next === 'object' && 'items' in next && next.items && (
        <Second
          label={next.itemsLabel ?? 'More'}
          items={next.items}
          beside={() => list.current?.querySelector<HTMLElement>(`:scope > [data-second="${second}"]`) ?? null}
          close={close}
          back={() => {
            list.current?.querySelector<HTMLElement>(`:scope > [data-second="${second}"]`)?.focus()
            setSecond(-1)
          }}
        />
      )}
    </div>
  )
}

const SECOND = 200

function Second({ label, items, beside, close, back }: { label: string; items: ReadonlyArray<Entry>; beside: () => HTMLElement | null; close: (back?: boolean) => void; back: () => void }): ReactElement {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<MotionStyle>({ left: 0, top: 0 })
  useLayoutEffect(() => {
    const b = beside()?.closest('.k-mn')?.getBoundingClientRect()
    const y = beside()?.getBoundingClientRect().top ?? 0
    if (!b || !box.current) return
    const right = b.right + 4
    setAt({ left: right + SECOND > window.innerWidth - 8 ? b.left - SECOND - 4 : right, top: Math.max(8, Math.min(y - 6, window.innerHeight - box.current.offsetHeight - 8)) })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- placed once, when it opens
  }, [])
  return (
    <motion.div {...useEnter()} ref={box} className="k-mn" role="menu" aria-label={label} style={{ width: SECOND, ...at }}>
      <Items items={items} close={close} back={back} />
    </motion.div>
  )
}

/** A button that opens a menu. Arrows, Home and End walk it, the right arrow, Enter and Space go into a second menu beside it, Escape, Tab and a press outside close it. */
export function Menu({ label, items, width = 240, align = 'end', side, trigger }: { label: string; items: ReadonlyArray<Entry>; width?: number; align?: 'start' | 'end'; side?: boolean; trigger: (p: TriggerProps) => ReactElement }): ReactElement {
  return (
    <Popover label={label} role="menu" width={width} align={align} side={side} trigger={trigger}>
      {(close) => <Items items={items} close={close} />}
    </Popover>
  )
}
