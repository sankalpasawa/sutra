import { useCallback, useSyncExternalStore } from 'react'

/** What stands in a request box and is not sent: the words, the files, the budget, the choices, and whether it is on its way. A project has its own
 *  box; Start and New project share the one of no project (''). It lives as long as the app is open, not as long as the page that shows it: a request
 *  can be written in two visits, and the answer to one that was sent counts wherever the owner is by then. */
const box = new Map<string, unknown>()
const told = new Set<() => void>()
const tell = (): void => told.forEach((f) => f())
const watch = (f: () => void): (() => void) => {
  told.add(f)
  return () => void told.delete(f)
}

export type Put<T> = (next: T | ((now: T) => T)) => void
/** One thing of a box. `empty` stands for it while nothing was put there; it is the same value at every render, so a list or an object is a constant. */
export function useKept<T>(project: string, what: string, empty: T): [T, Put<T>] {
  const key = `${project}.${what}`
  const read = useCallback((): T => (box.has(key) ? (box.get(key) as T) : empty), [key, empty])
  const put = useCallback<Put<T>>(
    (next) => {
      box.set(key, typeof next === 'function' ? (next as (now: T) => T)(read()) : next)
      tell()
    },
    [key, read],
  )
  return [useSyncExternalStore(watch, read), put]
}

const clear = (project: string): void => [...box.keys()].filter((key) => key.startsWith(`${project}.`)).forEach((key) => box.delete(key))
/** The request is out: the box is empty again. */
export function emptyBox(project: string): void {
  clear(project)
  tell()
}
/** A request that did not reach its project yet stands in the project's own box, with its dollars and the files that did not arrive (`late`): a file
 *  cannot travel in an address. */
export function keepRequest(project: string, text: string, usd: number | null = null, files: File[] = []): void {
  clear(project)
  for (const [what, value] of Object.entries({ text, usd, files, late: files })) box.set(`${project}.${what}`, value)
  tell()
}
