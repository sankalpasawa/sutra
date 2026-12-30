const LET_BE = 'sutra.attention.dismissed'

/** The runs that the owner put aside ("Let it be"), by the id of their task. They are kept in this browser. */
export function readLetBe(): ReadonlySet<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(LET_BE) ?? '[]')
    return new Set(Array.isArray(ids) ? ids.map(String) : [])
  } catch {
    return new Set()
  }
}
const watchers = new Set<() => void>()
/** Calls back each time something is put aside or put back. */
export function watchLetBe(tell: () => void): () => void {
  watchers.add(tell)
  return () => void watchers.delete(tell)
}
export function keepLetBe(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(LET_BE, JSON.stringify([...ids]))
  } catch {
    /* no store: it holds until the page is loaded again */
  }
  watchers.forEach((tell) => tell())
}
