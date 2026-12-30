/** Drafts of a recipe: what another page hands over, and what the owner wrote down somewhere else.
 *
 *  "Save as a recipe" on a finished run makes a draft on the server (POST /api/projects/{id}/save-as-recipe: made by code, nothing is saved) and
 *  hands it over as router state, `navigate('/recipes', { state: { recipeDraft: draft, recipeDraftFrom: 'Summer timetable' } })`. The Recipes page
 *  opens it in the editor, and the owner keeps it with Save. */
import { EMPTY_FORM, formFromRecipe, fromLines, importRecipe, normalizeBody } from './recipes'
import type { RecipeForm } from './recipes'

/** A draft that arrived, ready for the editor. */
export interface IncomingRecipeDraft {
  form: RecipeForm
  /** The project it came from, '' when the page that made it did not say. */
  from: string
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Read a draft out of the router state, whatever else that state carries. Null for anything that is not one: no state, state without
 *  `recipeDraft`, or a draft with no name, no overview and no steps, so an ordinary visit never opens an empty editor. */
export function recipeDraftFrom(state: unknown): IncomingRecipeDraft | null {
  if (!isObj(state) || !isObj(state.recipeDraft)) return null
  const raw = state.recipeDraft
  const title = (typeof raw.title === 'string' ? raw.title : '').trim()
  const body = normalizeBody(raw.body)
  if (!title && !body.overview && body.procedure.length === 0) return null
  return { form: formFromRecipe(title, body), from: (typeof state.recipeDraftFrom === 'string' ? state.recipeDraftFrom : '').trim() }
}

type Part = 'overview' | 'procedure' | 'specifications' | 'advice' | 'forbidden' | 'needs'
/** The heads a person may have written over a part. */
const HEADS: ReadonlyArray<[Part, RegExp]> = [
  ['overview', /^(overview|what it is for|about|goal)$/],
  ['procedure', /^(procedure|steps?(, in order)?|how( to do it)?|to do)$/],
  ['specifications', /^(specifications?|the result must be like this|result|checks?|must)$/],
  ['advice', /^(advice|good to know|notes?|tips?)$/],
  ['forbidden', /^(forbidden|never( do)?( this| these)?|do not|don['’]t)$/],
  ['needs', /^(needs from you|(what )?it asks (you )?for|needs?|what (it|you) needs?)$/],
]
const BULLET = /^(?:\d+[.)]|[-*•–])\s+/

/** What somebody wrote down, sorted into the fields of a recipe: a head they wrote over a part decides; without one, a list is the steps, the first
 *  line is the name and the other sentences say what it is for. Nothing is thrown away and nothing is made up. */
export function sortWords(text: string): RecipeForm {
  const found: Record<Part, string[]> = { overview: [], procedure: [], specifications: [], advice: [], forbidden: [], needs: [] }
  let title = ''
  let part: Part | null = null
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const words = line.replace(/^#+\s*/, '')
    const head = HEADS.find(([, re]) => re.test(words.replace(/:$/, '').toLowerCase()))
    if (head) part = head[0]
    else if (part) found[part].push(line.replace(BULLET, ''))
    else if (BULLET.test(line)) found.procedure.push(line.replace(BULLET, ''))
    else if (!title) title = words
    else found.overview.push(words)
  }
  const list = (p: Part): string => fromLines(found[p])
  return { ...EMPTY_FORM, title, overview: found.overview.join(' '), procedure: list('procedure'), specifications: list('specifications'), advice: list('advice'), forbidden: list('forbidden'), needs: list('needs') }
}

/** A text as a draft. A file that "Save as a file" wrote is read by the server, which knows its shape; any other text is sorted here. Nothing is saved. */
export async function draftFromText(text: string): Promise<RecipeForm> {
  if (!/^# \S/m.test(text) || !/^## +procedure\s*$/im.test(text)) return sortWords(text)
  const draft = await importRecipe(text)
  return formFromRecipe(draft.title, normalizeBody(draft.body))
}
