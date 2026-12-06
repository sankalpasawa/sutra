import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, MutableRefObject, ReactElement } from 'react'
import { Icon } from '../../components/ui/Icon'
import { ACCESS_WORDS, savedIn, sutraFolder } from '../../api/newProject'
import type { Access } from '../../api/newProject'

/** Where this project's work lives, as one chip that opens a small menu with the two explicit choices (deck 07's where chip):
 *
 *    A new folder in Sutra's folder   the default; the line under it is the folder it will be made at, named after the project
 *    A folder I already have          the desktop app's folder dialog, or in a browser (which has none) the path typed by hand
 *
 *  A folder of the owner's own is shown on the chip with what the team may do in it, and "Use Sutra's folder instead" is a button
 *  in plain words beside it, never a hover-only mark. The screen owns the folder and the trust question; this owns only the menu. */
export function WhereMenu({
  name,
  folder,
  access,
  busy,
  win,
  dialog,
  chipRef,
  onNew,
  onOwn,
  onChangeAccess,
}: {
  name: string
  /** The chosen folder, '' for Sutra's own. */
  folder: string
  access: Access | null
  busy: boolean
  win: boolean
  /** The desktop app's folder dialog exists here (a browser only takes a typed path). */
  dialog: boolean
  chipRef?: MutableRefObject<HTMLButtonElement | null>
  /** "A new folder in Sutra's folder" (also the button beside a folder of the owner's own). */
  onNew: () => void
  /** "A folder I already have". */
  onOwn: () => void
  onChangeAccess: () => void
}): ReactElement {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const chip = useRef<HTMLButtonElement | null>(null)
  const menuId = useId()
  const own = Boolean(folder)
  const made = sutraFolder(name, win)

  // a click outside closes the menu, as the Budget chip's popover does
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent): void => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  // the first choice takes the focus when the menu opens
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[role="menuitemradio"]')?.focus()
  }, [open])

  function setChip(el: HTMLButtonElement | null): void {
    chip.current = el
    if (chipRef) chipRef.current = el
  }

  function close(): void {
    setOpen(false)
    chip.current?.focus()
  }

  /** Escape closes the menu (the box's own Escape leaves an open popover alone); the arrows move between the two choices. */
  function onKeyDown(e: KeyboardEvent<HTMLSpanElement>): void {
    if (!open) return
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])
    if (items.length === 0) return
    e.preventDefault()
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length : at) - 1
    items[next].focus()
  }

  function pick(go: () => void): void {
    setOpen(false)
    go()
  }

  return (
    <div className="npf-where">
      <span className="npf-menu" ref={root} onKeyDown={onKeyDown}>
        <button
          ref={setChip}
          type="button"
          className="np-folder"
          disabled={busy}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-label={
            own && access
              ? `Folder ${folder}, ${ACCESS_WORDS[access]}. Choose a different folder`
              : `${savedIn(name, win)}. Change where it is saved`
          }
          onClick={() => setOpen((v) => !v)}
        >
          <Icon name="folder" size={15} />
          {own && access ? (
            <>
              <span className="npf-path">{folder}</span>
              <span className="npf-access">{ACCESS_WORDS[access]}</span>
            </>
          ) : (
            <span className="npf-saved">{savedIn(name, win)}</span>
          )}
          <Icon name="chevron" size={14} />
        </button>
        {open && (
          <div id={menuId} className="npf-menu-pop" role="menu" aria-label="Where the work is saved">
            <button type="button" role="menuitemradio" aria-checked={!own} className="npf-opt" onClick={() => pick(onNew)}>
              <span className="npf-opt-dot" aria-hidden="true" />
              <span className="npf-opt-text">
                <span className="npf-opt-title">A new folder in Sutra&apos;s folder</span>
                <span className="npf-opt-sub">
                  {made ? `Made at ${made}` : 'Made in Documents/Sutra Pro, named after the project'}
                </span>
              </span>
            </button>
            <button type="button" role="menuitemradio" aria-checked={own} className="npf-opt" onClick={() => pick(onOwn)}>
              <span className="npf-opt-dot" aria-hidden="true" />
              <span className="npf-opt-text">
                <span className="npf-opt-title">A folder I already have</span>
                <span className="npf-opt-sub">
                  {dialog
                    ? own
                      ? 'Choose a different folder on this computer'
                      : 'For work on files that are already on this computer'
                    : 'A browser has no folder dialog: you type the full path of the folder'}
                </span>
              </span>
            </button>
          </div>
        )}
      </span>
      {own && access && (
        <button type="button" className="btn ghost npf-small" disabled={busy} aria-label={`Change access, now ${ACCESS_WORDS[access]}`} onClick={onChangeAccess}>
          Change access
        </button>
      )}
      {own && (
        <button type="button" className="btn ghost npf-small" disabled={busy} onClick={onNew}>
          Use Sutra&apos;s folder instead
        </button>
      )}
    </div>
  )
}
