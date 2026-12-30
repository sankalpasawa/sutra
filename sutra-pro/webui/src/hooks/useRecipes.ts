import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { fetchRecipe, fetchRecipes } from '../api/recipes'
import type { RecipeCard, RecipeDetail } from '../api/recipes'

export type RecipeListState =
  | { status: 'loading' }
  | { status: 'ready'; archived: boolean; own: RecipeCard[]; starters: RecipeCard[] }
  /** The server has no Recipes routes: it was started without SUTRA_RECIPES_V1 (404 before anything else). */
  | { status: 'off' }
  | { status: 'error'; error: unknown }

/** The recipe list: the owner's (in use, or put away), then the starters. GET /api/recipes
 *  (`?archived=1` for the put-away ones) — loading, then ready; a 404 is 'off' (the switch is off),
 *  anything else 'error' with nothing shown (never sample recipes: there are none in the app). A
 *  reload keeps what is shown until the answer comes. */
export function useRecipeList(archived: boolean): RecipeListState & { reload: () => void } {
  const [state, setState] = useState<RecipeListState>({ status: 'loading' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setState((prev) => (prev.status === 'ready' && prev.archived === archived ? prev : { status: 'loading' }))
    fetchRecipes(archived)
      .then((list) => {
        if (alive) setState({ status: 'ready', archived, ...list })
      })
      .catch((err: unknown) => {
        if (!alive) return
        setState(err instanceof ApiError && err.status === 404 ? { status: 'off' } : { status: 'error', error: err })
      })
    return () => {
      alive = false
    }
  }, [archived, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}

export type RecipeDetailState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; recipe: RecipeDetail }
  | { status: 'missing' }
  | { status: 'error'; error: unknown }

/** One recipe with its words and its versions (`version` reads an earlier one). GET
 *  /api/recipes/{id}[?version=n] — a 404 is 'missing', never a sample recipe; a reload of the same
 *  recipe keeps it shown until the answer comes. */
export function useRecipeDetail(id: string | null, version: number | null): RecipeDetailState & { reload: () => void } {
  const [state, setState] = useState<RecipeDetailState>(id ? { status: 'loading' } : { status: 'idle' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!id) {
      setState({ status: 'idle' })
      return
    }
    let alive = true
    setState((prev) =>
      prev.status === 'ready' && prev.recipe.id === id && (version ?? prev.recipe.currentVersion) === prev.recipe.shownVersion
        ? prev
        : { status: 'loading' },
    )
    fetchRecipe(id, version)
      .then((recipe) => {
        if (alive) setState({ status: 'ready', recipe })
      })
      .catch((err: unknown) => {
        if (!alive) return
        setState(err instanceof ApiError && err.status === 404 ? { status: 'missing' } : { status: 'error', error: err })
      })
    return () => {
      alive = false
    }
  }, [id, version, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}
