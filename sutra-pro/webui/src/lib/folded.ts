/** Whether the owner folded the sidebar on the ordinary pages, kept in this browser. (Beside a project it is a setting: lib/theme useNarrow.)
 *  null means that they never chose. A store that cannot be read or written is no choice. */
const KEY = 'sutra:sidebar-folded'

export function readFolded(): boolean | null {
  try {
    const kept = localStorage.getItem(KEY)
    return kept === 'yes' ? true : kept === 'no' ? false : null
  } catch {
    return null
  }
}
export function keepFolded(folded: boolean): void {
  try {
    localStorage.setItem(KEY, folded ? 'yes' : 'no')
  } catch {
    /* no store: the choice holds until the page is closed */
  }
}
