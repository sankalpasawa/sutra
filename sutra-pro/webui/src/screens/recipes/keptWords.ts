import type { RecipeForm } from '../../api/recipes'

/** The words of a recipe that was begun and not saved, for as long as the window is open: leaving the page loses nothing. The key is the recipe's id,
 *  or NEW_KEY for a new one, which also remembers the project it came from. */
export interface KeptWords {
  form: RecipeForm
  /** What the editor began with, so it knows what you changed. */
  first: RecipeForm
  from: string
}
export const NEW_KEY = 'new'

const kept = new Map<string, KeptWords>()
export const keepWords = (key: string, words: KeptWords): void => void kept.set(key, words)
export const keptWords = (key: string): KeptWords | undefined => kept.get(key)
export const dropWords = (key: string): void => void kept.delete(key)
