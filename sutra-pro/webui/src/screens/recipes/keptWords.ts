import { useSyncExternalStore } from 'react'
import { EMPTY_FORM } from '../../api/recipes'
import type { RecipeForm } from '../../api/recipes'

/** A new recipe begins with room for two steps. */
export const BLANK: RecipeForm = { ...EMPTY_FORM, procedure: '\n' }

/** The words of recipes that were begun and not saved, for as long as the window is open: leaving the page loses nothing, and the list shows them.
 *  The key is the recipe's id for a change; every new recipe has a number of its own (`newKey`), so one never takes the place of another. */
export interface KeptWords {
  form: RecipeForm
  /** What the editor began with, so it knows what you changed. */
  first: RecipeForm
  /** The project whose run it was made from, '' for any other. */
  from: string
  /** The pasted text that is not sorted in yet. */
  text: string
}

let kept: ReadonlyMap<string, KeptWords> = new Map()
const told = new Set<() => void>()
const watch = (f: () => void): (() => void) => {
  told.add(f)
  return () => void told.delete(f)
}
const put = (next: ReadonlyMap<string, KeptWords>): void => {
  kept = next
  told.forEach((f) => f())
}

export const keepWords = (key: string, words: KeptWords): void => put(new Map(kept).set(key, words))
export const keptWords = (key: string): KeptWords | undefined => kept.get(key)
export const useKeptWords = (): ReadonlyMap<string, KeptWords> => useSyncExternalStore(watch, () => kept)
/** They are saved, or not wanted any more. Without a key, all of them. */
export function dropWords(key?: string): void {
  if (key === undefined) put(new Map())
  else if (kept.has(key)) put(new Map([...kept].filter(([k]) => k !== key)))
}

const NEW = 'new-'
export const newKey = (n: string): string => `${NEW}${n}`
/** The new recipes that are begun, with the number that opens each. */
export const newOnes = (all: ReadonlyMap<string, KeptWords>): Array<KeptWords & { n: string }> => [...all].filter(([k]) => k.startsWith(NEW)).map(([k, words]) => ({ ...words, n: k.slice(NEW.length) }))
/** A number that no begun recipe has. */
export function freeNumber(): string {
  let n = 1
  while (kept.has(newKey(String(n)))) n += 1
  return String(n)
}
/** The draft of a run, and its number. The same draft given twice is one: what you wrote in it stays. */
export function keepRun(form: RecipeForm, from: string): string {
  const same = newOnes(kept).find((w) => w.from === from && JSON.stringify(w.first) === JSON.stringify(form))
  if (same) return same.n
  const n = freeNumber()
  keepWords(newKey(n), { form, first: form, from, text: '' })
  return n
}
