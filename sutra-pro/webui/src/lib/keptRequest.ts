import { useCallback, useSyncExternalStore } from 'react'
import { clearDraft, loadDraft, saveDraft } from './draft'

/** What stands in a box and is not sent: the words, the files, the budget, the choices, and whether it is on its way. Every project has its own box, and
 *  so has every chat and every question; Start and New project share the one of no project (''). It lives as long as the app is open, not as long as the page that shows it:
 *  a request can be written in two visits, and the answer to one that was sent counts wherever the owner is by then. Its words, and the files that the
 *  server already holds ('refs'), are also there when the app is opened again (lib/draft). */
const box = new Map<string, unknown>()
const opened = new Set<string>()
const told = new Set<() => void>()
const tell = (): void => told.forEach((f) => f())
const watch = (f: () => void): (() => void) => {
  told.add(f)
  return () => void told.delete(f)
}
const draft = (place: string): string => place || 'request'
/** The box of a question that a team asked: the owner's own words, not sent yet. */
export const questionBox = (messageId: number | string): string => `ask-${messageId}`
function open(place: string): void {
  if (opened.has(place)) return
  opened.add(place)
  const { text, files } = loadDraft(draft(place))
  if (text) box.set(`${place}.text`, text)
  if (files.length) box.set(`${place}.refs`, files)
}
function put(place: string, what: string, value: unknown): void {
  box.set(`${place}.${what}`, value)
  if (what === 'text' || what === 'refs') saveDraft(draft(place), { text: (box.get(`${place}.text`) as string) ?? '', files: (box.get(`${place}.refs`) as []) ?? [] })
}

export type Put<T> = (next: T | ((now: T) => T)) => void
/** One thing of a box. `empty` stands for it while nothing was put there; it is the same value at every render, so a list or an object is a constant. */
export function useKept<T>(place: string, what: string, empty: T): [T, Put<T>] {
  const read = useCallback((): T => {
    open(place)
    return box.has(`${place}.${what}`) ? (box.get(`${place}.${what}`) as T) : empty
  }, [place, what, empty])
  const set = useCallback<Put<T>>(
    (next) => {
      put(place, what, typeof next === 'function' ? (next as (now: T) => T)(read()) : next)
      tell()
    },
    [place, what, read],
  )
  return [useSyncExternalStore(watch, read), set]
}

function clear(place: string): void {
  opened.add(place)
  for (const key of [...box.keys()]) if (key.startsWith(`${place}.`)) box.delete(key)
  clearDraft(draft(place))
}
/** It is out: the box is empty again. Without a name, every box. */
export function emptyBox(place?: string): void {
  if (place !== undefined) clear(place)
  else {
    opened.forEach(clear)
    opened.clear()
  }
  tell()
}
/** What was typed into one box goes into another that holds no words; false when nothing was typed, or the other one is taken. */
export function moveWords(from: string, to: string): boolean {
  open(from)
  open(to)
  const words = box.get(`${from}.text`) as string | undefined
  if (!words?.trim() || box.get(`${to}.text`)) return false
  clear(from)
  put(to, 'text', words)
  tell()
  return true
}
/** A request that did not reach its project yet stands in the project's own box, with its dollars, the files that did not arrive (`late`: a file cannot
 *  travel in an address) and the ones that did (`there`). */
export function keepRequest(project: string, text: string, usd: number | null = null, late: File[] = [], there: File[] = []): void {
  clear(project)
  for (const [what, value] of Object.entries({ text, usd, files: late, late, there })) put(project, what, value)
  tell()
}
