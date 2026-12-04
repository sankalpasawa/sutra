/** The hand-off for "Save as a recipe".
 *
 *  A finished project becomes a DRAFT recipe on the server: POST /api/projects/{id}/save-as-recipe
 *  {} -> {title, body, draft: true} (sutra_app/orchestrator/api/recipes.py:156-159 — made by code,
 *  no model call, and NOTHING is saved). The press that makes it lives on another screen (the
 *  project header, a finished run in Attention), so the draft travels to the Recipes screen as
 *  router state and opens the editor prefilled; the owner keeps it with Save, which is the ordinary
 *  POST /api/recipes (api/recipes.py:102-105). Without this the draft was made and thrown away.
 *
 *  The caller writes:  navigate('/recipes', { state: { recipeDraft: draft, recipeDraftFrom: 'this run' } })
 */
import { formFromRecipe, normalizeBody } from './recipes'
import type { RecipeForm } from './recipes'

/** What a caller puts in the router state. `recipeDraftFrom` is the owner's words for where the
 *  draft came from ("this project" when it is left out), used in the editor's heading. */
export interface RecipeDraftState {
  recipeDraft: unknown
  recipeDraftFrom?: string
}

/** A draft that arrived, ready for the editor. */
export interface IncomingRecipeDraft {
  /** The editor's fields, filled from the server's draft. */
  form: RecipeForm
  /** Where it came from, in the owner's words. */
  from: string
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

export const DEFAULT_DRAFT_SOURCE = 'this project'

/** Read a draft recipe out of the router state, whatever else that state carries.
 *
 *  Returns null for anything that is not one — no state, state without `recipeDraft`, or a draft
 *  with no name, no overview and no steps — so an ordinary visit to /recipes never opens a blank
 *  editor. Everything else is normalized the same way an imported draft is (normalizeBody), so a
 *  part the server left out is simply empty. */
export function recipeDraftFrom(state: unknown): IncomingRecipeDraft | null {
  if (!isObj(state) || !isObj(state.recipeDraft)) return null
  const raw = state.recipeDraft
  const title = (typeof raw.title === 'string' ? raw.title : '').trim()
  const body = normalizeBody(raw.body)
  if (!title && !body.overview && body.procedure.length === 0) return null
  const from = (typeof state.recipeDraftFrom === 'string' ? state.recipeDraftFrom : '').trim()
  return { form: formFromRecipe(title, body), from: from || DEFAULT_DRAFT_SOURCE }
}
