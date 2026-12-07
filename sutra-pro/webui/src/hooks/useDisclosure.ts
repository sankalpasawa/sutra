import { useCallback, useEffect, useId, useState, type RefObject } from 'react'

/** The one disclosure model (D536): everything starts CLOSED. There is no `defaultOpen`. The only things that ever open
 *  a disclosure on their own are `reveal` (a fact the caller computes: "this holds the selected note", "this matches the
 *  search", "this is the route's team") and the user's own click. A reveal opens; it never closes and never opens a
 *  sibling, and after it the user can close it again. */

export interface DisclosureButtonProps {
  id: string
  'aria-expanded': boolean
  'aria-controls': string
  onClick: () => void
}

export interface DisclosurePanelProps {
  id: string
  role: 'region'
  'aria-labelledby': string
  hidden: boolean
}

export interface DisclosureState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
  buttonProps: DisclosureButtonProps
  panelProps: DisclosurePanelProps
}

/** One disclosure. `reveal` true on mount opens it at once (no flash of the closed state); flipping to true opens it; true to
 *  false leaves it as it is. A re-render that keeps `reveal` true never undoes the user's own close. */
export function useDisclosure(opts: { reveal?: boolean } = {}): DisclosureState {
  const reveal = opts.reveal === true
  const base = useId()
  const [open, setOpen] = useState<boolean>(reveal)
  useEffect(() => {
    if (reveal) setOpen(true)
  }, [reveal])
  const toggle = useCallback(() => setOpen((o) => !o), [])
  const buttonId = `${base}-btn`
  const panelId = `${base}-panel`
  return {
    open,
    setOpen,
    toggle,
    buttonProps: { id: buttonId, 'aria-expanded': open, 'aria-controls': panelId, onClick: toggle },
    panelProps: { id: panelId, role: 'region', 'aria-labelledby': buttonId, hidden: !open },
  }
}

export interface DisclosureSet {
  isOpen: (key: string) => boolean
  toggle: (key: string) => void
  /** Open exactly these keys (the ancestor chain of a selection). Nothing is closed. */
  reveal: (keys: readonly string[]) => void
  /** The only bulk action: close every node. There is no "expand all". */
  collapseAll: () => void
}

/** Many disclosures keyed by id (a tree). Starts empty: every node closed. `toggle`, `reveal` and `collapseAll` keep a stable
 *  identity, so a caller can put them in an effect's dependency list. */
export function useDisclosureSet(): DisclosureSet {
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(() => new Set())
  const isOpen = useCallback((key: string) => openKeys.has(key), [openKeys])
  const toggle = useCallback((key: string) => {
    setOpenKeys((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }, [])
  const reveal = useCallback((keys: readonly string[]) => {
    setOpenKeys((prev) => {
      if (keys.every((k) => prev.has(k))) return prev
      const next = new Set(prev)
      for (const k of keys) next.add(k)
      return next
    })
  }, [])
  const collapseAll = useCallback(() => {
    setOpenKeys((prev) => (prev.size === 0 ? prev : new Set()))
  }, [])
  return { isOpen, toggle, reveal, collapseAll }
}

/** The ancestor chain of `key`, root first, `key` itself excluded. A key that is not in the map (a note the tree does not
 *  hold) has no ancestors, so revealing it opens nothing. A cycle in the map ends the walk instead of looping. */
export function ancestorsOf(parentOf: ReadonlyMap<string, string | null>, key: string): string[] {
  const chain: string[] = []
  const seen = new Set<string>([key])
  let parent = parentOf.get(key)
  while (parent != null && !seen.has(parent)) {
    chain.unshift(parent)
    seen.add(parent)
    parent = parentOf.get(parent)
  }
  return chain
}

const ARROWS = new Set(['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'])

/** A tree item's element: `role="treeitem"`, ideally a `<button>` (so Enter and Space work natively), with `aria-level`
 *  (1-based; derived from nesting when absent) and, on a branch, `aria-expanded`. The hook owns `tabindex`: do not set it. */
function levelOf(el: HTMLElement, container: HTMLElement): number {
  const given = Number(el.getAttribute('aria-level'))
  if (given > 0) return given
  let depth = 1
  for (let p = el.parentElement; p && p !== container; p = p.parentElement) {
    if (p.getAttribute('role') === 'treeitem') depth += 1
  }
  return depth
}

/** The tree items a person can reach now: not inside a `[hidden]` region and not beneath a branch that says
 *  `aria-expanded="false"`, in document order. */
function visibleItems(container: HTMLElement): { el: HTMLElement; level: number }[] {
  const out: { el: HTMLElement; level: number }[] = []
  let hideBelow = Infinity
  for (const el of container.querySelectorAll<HTMLElement>('[role="treeitem"]')) {
    const level = levelOf(el, container)
    if (level <= hideBelow) hideBelow = Infinity
    if (level > hideBelow || el.closest('[hidden]')) continue
    out.push({ el, level })
    if (el.getAttribute('aria-expanded') === 'false') hideBelow = level
  }
  return out
}

/** WAI-ARIA tree keys with a roving tabindex, on the DOM of `containerRef` (`role="tree"`). Up and Down move, Home and End
 *  jump to the first and last reachable item, Right opens a closed branch (a click on the item) or moves to its first child,
 *  Left closes an open branch or moves to the parent. Exactly one item is tabbable: the one last focused, else the first. */
export function useTreeNav(containerRef: RefObject<HTMLElement>): void {
  const [teardown] = useState(() => ({ current: null as null | (() => void), el: null as null | HTMLElement }))

  // Runs after every render: the container may appear late (after a load), and rows come and go.
  useEffect(() => {
    const el = containerRef.current
    if (el === teardown.el) return
    teardown.current?.()
    teardown.current = null
    teardown.el = el
    if (!el) return

    let active: HTMLElement | null = null
    const sync = (): void => {
      const reachable = visibleItems(el)
      if (!active || !reachable.some((r) => r.el === active)) active = reachable[0]?.el ?? null
      for (const item of el.querySelectorAll<HTMLElement>('[role="treeitem"]')) {
        const want = item === active ? '0' : '-1'
        if (item.getAttribute('tabindex') !== want) item.setAttribute('tabindex', want)
      }
    }
    const onFocusIn = (e: FocusEvent): void => {
      const item = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')
      if (item && el.contains(item)) {
        active = item
        sync()
      }
    }
    const move = (to: HTMLElement | undefined): void => {
      if (to) {
        active = to
        sync()
        to.focus()
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!ARROWS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const item = e.target as HTMLElement
      if (item.getAttribute('role') !== 'treeitem') return // a key typed inside a control within a row is that control's
      const reachable = visibleItems(el)
      const at = reachable.findIndex((r) => r.el === item)
      if (at < 0) return
      e.preventDefault()
      const { level } = reachable[at]
      const expanded = item.getAttribute('aria-expanded')
      switch (e.key) {
        case 'ArrowDown':
          move(reachable[at + 1]?.el)
          break
        case 'ArrowUp':
          move(reachable[at - 1]?.el)
          break
        case 'Home':
          move(reachable[0]?.el)
          break
        case 'End':
          move(reachable[reachable.length - 1]?.el)
          break
        case 'ArrowRight':
          if (expanded === 'false') item.click()
          else if (expanded === 'true' && reachable[at + 1] && reachable[at + 1].level > level) move(reachable[at + 1].el)
          break
        case 'ArrowLeft':
          if (expanded === 'true') item.click()
          else {
            for (let i = at - 1; i >= 0; i -= 1) {
              if (reachable[i].level < level) {
                move(reachable[i].el)
                break
              }
            }
          }
          break
      }
    }
    const observer = new MutationObserver(sync)
    observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'hidden'] })
    el.addEventListener('focusin', onFocusIn)
    el.addEventListener('keydown', onKeyDown)
    sync()
    teardown.current = () => {
      observer.disconnect()
      el.removeEventListener('focusin', onFocusIn)
      el.removeEventListener('keydown', onKeyDown)
    }
  })

  useEffect(
    () => () => {
      teardown.current?.()
      teardown.current = null
      teardown.el = null
    },
    [teardown],
  )
}
