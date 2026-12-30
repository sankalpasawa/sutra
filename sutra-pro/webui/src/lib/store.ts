import { useSyncExternalStore } from 'react'

export interface Store<T> {
  get: () => T
  set: (next: T) => void
  use: () => T
}

/** A value that lives as long as the app is open, not as long as the page that shows it: every part that shows it has the same one. */
export function createStore<T>(first: T): Store<T> {
  let now = first
  const told = new Set<() => void>()
  const watch = (f: () => void): (() => void) => {
    told.add(f)
    return () => void told.delete(f)
  }
  const get = (): T => now
  return {
    get,
    set: (next) => {
      now = next
      told.forEach((f) => f())
    },
    use: () => useSyncExternalStore(watch, get, get),
  }
}
