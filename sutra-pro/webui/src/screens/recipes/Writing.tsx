import { useCallback, useState } from 'react'
import type { ReactElement } from 'react'
import { createRecipe, formFromRecipe, originNote, payloadFromForm, updateRecipe } from '../../api/recipes'
import type { RecipeDetail, RecipeForm } from '../../api/recipes'
import { teamRoute } from '../../lib/routes'
import { RecipeEditor } from './RecipeEditor'
import type { EditorSays } from './RecipeEditor'
import { BLANK, dropWords, keepWords, keptWords } from './keptWords'

const RECIPES = { label: 'Recipes', to: '/recipes' }

/** The editor on what stands under `at` in the kept words: a new recipe, the draft of a run, or a change to `recipe`. Give it `at` as its key. */
export function Writing({ at, recipe, teams, onSaved, onLeave }: { at: string; recipe: RecipeDetail | null; teams: ReadonlyArray<{ id: string; name: string }>; onSaved: (id: string) => void; onLeave: () => void }): ReactElement {
  const [began] = useState(() => keptWords(at))
  const [first] = useState(() => (recipe ? formFromRecipe(recipe.title, recipe.body) : (began?.first ?? BLANK)))
  const from = began?.from ?? ''
  const home = teams.find((t) => t.name === from)
  const onKeep = useCallback(
    (form: RecipeForm, text: string, changed: boolean) => {
      if (changed || from) keepWords(at, { form, first, from, text })
      else dropWords(at)
    },
    [at, first, from],
  )
  const says: EditorSays = recipe
    ? { crumb: RECIPES, title: recipe.title, h1: 'Change the recipe.', sub: 'It holds from the next start on.' }
    : from
      ? { crumb: home ? { label: home.name, to: teamRoute(home.id) } : RECIPES, title: 'Save as a recipe', h1: 'Keep this run as a recipe.', sub: 'Filled in from what the team did. Read it once, and change what you like.' }
      : { crumb: RECIPES, title: 'New recipe', h1: 'Write a recipe.', sub: 'Only the name and one step are needed. Or open a finished run and choose “Save as a recipe”.' }
  return (
    <RecipeEditor
      says={says}
      start={began?.form ?? first}
      first={first}
      pasted={began?.text ?? ''}
      version={recipe?.currentVersion ?? null}
      paste={!recipe && !from}
      onKeep={onKeep}
      onLeave={() => {
        dropWords(at)
        onLeave()
      }}
      onSave={async (form) => {
        const payload = payloadFromForm(form)
        const saved = recipe ? await updateRecipe(recipe.id, payload) : await createRecipe({ ...payload, note: from && home ? originNote(from) : payload.note })
        dropWords(at)
        onSaved(saved.id)
      }}
    />
  )
}
