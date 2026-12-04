import { useMemo } from 'react'

export interface ArchivedState {
  /** This project was deleted (hidden, D426) or merged away: writes are refused (boot.py:40-41). */
  archived: boolean
  /** The banner text the server wrote (boot.py:78-89 archived_note), '' when none. */
  note: string
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Read `archived` and the banner `note` straight from the page's boot block (`<script id="sutra-boot">`), which the
 *  server writes for a deleted or merged-away project (boot.py). boot.ts does not carry these two fields (it is the
 *  shared loader), so this reads the JSON itself; a block without them, or no block at all, is "not archived". */
export function readArchivedBoot(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): ArchivedState {
  const el = doc?.getElementById('sutra-boot')
  if (!el || !el.textContent) return { archived: false, note: '' }
  try {
    const boot: unknown = JSON.parse(el.textContent)
    if (!isObj(boot)) return { archived: false, note: '' }
    return { archived: boot.archived === true, note: typeof boot.note === 'string' ? boot.note : '' }
  } catch {
    return { archived: false, note: '' }
  }
}

/** The archived state of the project being shown, from the boot block. Memoised: the boot block is per launch and never
 *  changes while the tab is open. */
export function useArchivedBanner(): ArchivedState {
  return useMemo(() => readArchivedBoot(), [])
}
