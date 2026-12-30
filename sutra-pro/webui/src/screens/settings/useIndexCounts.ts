import { useEffect, useState } from 'react'
import { fetchDoctor } from '../../api/logs'
import { fetchNotes } from '../../api/notes'
import { fetchRecurring } from '../../api/recurring'

/** What the index says beside a page: how many tasks recur, how many notes there are, and whether the health check found something. null is not known yet. */
export interface IndexCounts {
  recurring: number | null
  notes: number | null
  health: 'done' | 'ask' | 'bad' | null
}

/** Every page of Settings and of the logs draws the index, so the numbers are read at most once in this time. */
const FRESH_MS = 30_000
let held: IndexCounts = { recurring: null, notes: null, health: null }
let readAt = 0
const listeners = new Set<() => void>()

function put(part: Partial<IndexCounts>): void {
  held = { ...held, ...part }
  for (const tell of listeners) tell()
}

/** A page that changed one of the numbers says so, and the index follows at once. */
export const tellIndex = put

/** Forget what was read (a test starts with nothing known). */
export function resetIndexCounts(): void {
  held = { recurring: null, notes: null, health: null }
  readAt = 0
}

function read(): void {
  if (Date.now() - readAt < FRESH_MS) return
  readAt = Date.now()
  // a number that cannot be read is left out: the index only leads to the pages, and each page says its own failure
  fetchRecurring().then((rows) => put({ recurring: rows.length }), () => undefined)
  fetchNotes().then((d) => put({ notes: d.notes.length }), () => undefined)
  fetchDoctor().then((d) => put({ health: d.summary.fail > 0 ? 'bad' : d.summary.warn > 0 ? 'ask' : 'done' }), () => undefined)
}

export function useIndexCounts(): IndexCounts {
  const [counts, setCounts] = useState(held)
  useEffect(() => {
    const tell = (): void => setCounts(held)
    listeners.add(tell)
    tell()
    read()
    return () => {
      listeners.delete(tell)
    }
  }, [])
  return counts
}
