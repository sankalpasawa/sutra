/** Whether the owner folded the sidebar, kept in this browser: once for the ordinary pages and once for the pages where work is watched, because
 *  there it starts folded. null means that they never chose. A store that cannot be read or written is no choice. */
const KEY = 'sutra:sidebar-folded'
export type Where = 'page' | 'run'

const read = (): Partial<Record<Where, boolean>> => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    return raw !== null && typeof raw === 'object' ? (raw as Partial<Record<Where, boolean>>) : {}
  } catch {
    return {}
  }
}
export function readFolded(where: Where): boolean | null {
  const kept = read()[where]
  return typeof kept === 'boolean' ? kept : null
}
export function keepFolded(where: Where, folded: boolean): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [where]: folded }))
  } catch {
    /* no store: the choice holds until the page is closed */
  }
}
