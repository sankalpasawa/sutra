import { EMPTY_FORM } from '../../api/recipes'
import type { RecipeForm } from '../../api/recipes'
import { createStore } from '../../lib/store'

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

const kept = createStore<ReadonlyMap<string, KeptWords>>(new Map())

export const keepWords = (key: string, words: KeptWords): void => kept.set(new Map(kept.get()).set(key, words))
export const keptWords = (key: string): KeptWords | undefined => kept.get().get(key)
export const useKeptWords = kept.use
/** They are saved, or not wanted any more. Without a key, all of them. */
export function dropWords(key?: string): void {
  if (key === undefined) kept.set(new Map())
  else if (kept.get().has(key)) kept.set(new Map([...kept.get()].filter(([k]) => k !== key)))
}

const NEW = 'new-'
export const newKey = (n: string): string => `${NEW}${n}`
/** The new recipes that are begun, with the number that opens each. */
export const newOnes = (all: ReadonlyMap<string, KeptWords>): Array<KeptWords & { n: string }> => [...all].filter(([k]) => k.startsWith(NEW)).map(([k, words]) => ({ ...words, n: k.slice(NEW.length) }))
/** A number that no begun recipe has. */
export function freeNumber(): string {
  let n = 1
  while (kept.get().has(newKey(String(n)))) n += 1
  return String(n)
}
/** The draft of a run, and its number. The same draft given twice is one: what you wrote in it stays. */
export function keepRun(form: RecipeForm, from: string): string {
  const same = newOnes(kept.get()).find((w) => w.from === from && JSON.stringify(w.first) === JSON.stringify(form))
  if (same) return same.n
  const n = freeNumber()
  keepWords(newKey(n), { form, first: form, from, text: '' })
  return n
}
