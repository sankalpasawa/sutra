import '../styles/recipes.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { draftFromText, recipeDraftFrom } from '../api/recipeDraft'
import { EMPTY_FORM, LIMITS, archiveRecipe, copyRecipe, createRecipe, formFromRecipe, originNote, payloadFromForm, revertRecipe, updateRecipe } from '../api/recipes'
import type { RecipeCard, RecipeForm } from '../api/recipes'
import { isArchivedTeam } from '../api/sections'
import { Button } from '../components/ui/Button'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { Toast } from '../components/ui/Toast'
import { useRecipeDetail, useRecipeList } from '../hooks/useRecipes'
import { useSectionsStore } from '../hooks/useSections'
import { useTeamList } from '../hooks/useTeamList'
import { teamRoute } from '../lib/routes'
import { Held } from './new/Held'
import { RecipeEditor } from './recipes/RecipeEditor'
import { RecipeList } from './recipes/RecipeList'
import { RecipeReader } from './recipes/RecipeReader'
import { RecipeVersions } from './recipes/RecipeVersions'
import { StartRecipe } from './recipes/StartRecipe'
import { NEW_KEY, dropWords, keepWords, keptWords } from './recipes/keptWords'
import { useRecipeStart } from './recipes/useRecipeStart'
import { useGate } from './start/useGate'

/** How long a recipe that was put away can be taken back at the foot of the window. */
export const UNDO_MS = 10_000
const why = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.')
/** A new recipe begins with room for two steps. */
const BLANK: RecipeForm = { ...EMPTY_FORM, procedure: '\n' }

/** Recipes: work you can start again. The address says what is open: `?recipe=<id>[&version=<n>]`, `?edit=<id>`, `?new=1`. A finished run that is saved
 *  as a recipe arrives as a draft in the router state and opens in the editor. */
export function RecipesScreen(): ReactElement {
  const navigate = useNavigate()
  const { state: given } = useLocation()
  const [params, setParams] = useSearchParams()
  const { teams } = useTeamList()
  const { doc } = useSectionsStore()
  const list = useRecipeList(false)
  const away = useRecipeList(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<'' | 'start' | 'versions'>('')
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null)
  const { pass, gate } = useGate()
  const starting = useRecipeStart()
  const file = useRef<HTMLInputElement>(null)

  const ready = list.status === 'ready' ? list : null
  const gone = away.status === 'ready' ? away.own : []
  const editing = params.get('edit')
  const writing = params.get('new') === '1'
  const asked = editing ?? params.get('recipe')
  const chosen = writing ? null : (asked ?? ready?.own[0]?.id ?? ready?.starters[0]?.id ?? null)
  const version = Number(params.get('version')) || null
  const detail = useRecipeDetail(chosen, editing ? null : version)
  const recipe = detail.status === 'ready' && detail.recipe.id === chosen ? detail.recipe : null

  // a finished run that was saved as a recipe: its draft moves into the editor, and out of the history entry
  useEffect(() => {
    const draft = recipeDraftFrom(given)
    if (!draft) return
    keepWords(NEW_KEY, { form: draft.form, first: draft.form, from: draft.from || 'a finished run' })
    navigate('/recipes?new=1', { replace: true, state: null })
  }, [given, navigate])

  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(null), UNDO_MS)
    return () => clearTimeout(t)
  }, [undo])

  const go = (to: Record<string, string>, replace = false): void => {
    setError('')
    setOpen('')
    setParams(to, { replace })
  }
  const reload = (): void => {
    list.reload()
    away.reload()
    detail.reload()
  }
  /** One write: the server's own sentence when it refuses. */
  const run = async (write: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await write()
    } catch (err) {
      setError(why(err))
    } finally {
      setBusy(false)
    }
  }
  const setAway = (r: { id: string; title: string }, on: boolean): Promise<void> =>
    run(async () => {
      await archiveRecipe(r.id, on)
      setUndo(on ? { id: r.id, title: r.title } : null)
      if (on) go({})
      reload()
    })
  const read = (picked: File): Promise<void> =>
    run(async () => {
      const text = await picked.text()
      if (text.length > LIMITS.markdown) throw new Error(`${picked.name} is too long for a recipe: the most is ${LIMITS.markdown.toLocaleString()} characters.`)
      const form = await draftFromText(text)
      keepWords(NEW_KEY, { form, first: BLANK, from: '' })
      go({ new: '1' })
    })

  const key = editing ?? NEW_KEY
  const words = keptWords(key)
  const first = editing ? (recipe ? formFromRecipe(recipe.title, recipe.body) : null) : (words?.first ?? BLANK)
  const from = words?.from ?? ''
  const onKeep = useCallback(
    (form: RecipeForm | null) => {
      if (form && first) keepWords(key, { form, first, from })
      else if (!from) dropWords(key)
    },
    // the words the editor began with do not change while it is open
    [key, from, first === null],
  )

  if (starting.held) return <Held made={starting.held.made} busy={starting.held.busy} onRetry={starting.retry} onStart={starting.start} />

  if ((writing || editing) && first && list.status !== 'off') {
    const home = teams.find((t) => t.name === from)
    const leave = (id: string | null): void => {
      dropWords(key)
      go(id ? { recipe: id } : {})
    }
    return (
      <RecipeEditor
        key={key}
        says={
          editing
            ? { crumb: { label: 'Recipes', to: '/recipes' }, title: recipe?.title ?? '', h1: 'Change the recipe.', sub: 'It holds from the next start on.' }
            : from
              ? { crumb: home ? { label: home.name, to: teamRoute(home.id) } : { label: 'Recipes', to: '/recipes' }, title: 'Save as a recipe', h1: 'Keep this run as a recipe.', sub: 'Filled in from what the team did. Read it once, and change what you like.' }
              : { crumb: { label: 'Recipes', to: '/recipes' }, title: 'New recipe', h1: 'Write a recipe.', sub: 'Only the name and one step are needed. Or open a finished run and choose “Save as a recipe”.' }
        }
        start={words?.form ?? first}
        first={first}
        version={editing ? (recipe?.currentVersion ?? null) : null}
        paste={!editing && !from}
        onKeep={onKeep}
        onLeave={() => leave(editing)}
        onSave={async (form) => {
          const payload = payloadFromForm(form)
          const saved = editing ? await updateRecipe(editing, payload) : await createRecipe({ ...payload, note: from && home ? originNote(from) : payload.note })
          reload()
          leave(saved.id)
        }}
      />
    )
  }

  const mine = teams.filter((t) => !isArchivedTeam(doc, t.id)).map((t) => ({ id: t.id, name: t.name }))
  const home = recipe?.origin ? (mine.find((t) => t.name === recipe.origin) ?? null) : null
  const body = (): ReactElement => {
    if (list.status === 'loading') return <Waiting label="Loading the recipes" />
    if (list.status === 'error') return <Failed title="Your recipes could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={list.reload} />
    if (list.status === 'off' || !ready)
      return (
        <Nothing title="Recipes are switched off" text="This copy of Sutra Pro was started without them. They come on with the switch SUTRA_RECIPES_V1=1 when it starts." />
      )
    return (
      <div className="rc-split">
        <RecipeList own={ready.own} starters={ready.starters} away={gone} on={chosen ?? ''} onOpen={(id) => go({ recipe: id })} onBack={(r: RecipeCard) => setAway(r, false)} />
        {recipe ? (
          <RecipeReader
            key={recipe.id}
            recipe={recipe}
            team={home}
            busy={busy}
            acts={{
              start: () => setOpen('start'),
              change: () => go({ edit: recipe.id }),
              copy: () =>
                void run(async () => {
                  const made = await copyRecipe(recipe.id)
                  reload()
                  go({ edit: made.id })
                }),
              versions: () => setOpen('versions'),
              putAway: () => void setAway(recipe, true),
              bringBack: () => void setAway(recipe, false),
              goBack: () => back(recipe.id, recipe.shownVersion),
              current: () => go({ recipe: recipe.id }),
            }}
          />
        ) : (
          <div className="rc-read">
            {detail.status === 'missing' ? (
              <Nothing title="That recipe is not here" text="It may be gone, or it never had this version. Pick another one from the list." />
            ) : detail.status === 'error' ? (
              <Failed title="This recipe could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={detail.reload} />
            ) : (
              chosen && <Waiting label="Loading the recipe" />
            )}
          </div>
        )}
      </div>
    )
  }
  const back = (id: string, to: number): void =>
    void run(async () => {
      await revertRecipe(id, to)
      go({ recipe: id })
      reload()
    })
  return (
    <>
      <Page
        label="Recipes"
        title="Recipes"
        h1="Work you can start again."
        sub="A recipe keeps the steps and the checks of a run that went well."
        flush
        fixed
        actions={
          ready && (
            <>
              <input
                ref={file}
                type="file"
                hidden
                tabIndex={-1}
                aria-label="A recipe file"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                onChange={(e) => {
                  const picked = e.target.files?.[0]
                  e.target.value = ''
                  if (picked) void read(picked)
                }}
              />
              <Button look="ghost" icon="upload" disabled={busy} onClick={() => file.current?.click()}>
                Open a file
              </Button>
              <Button icon="plus" onClick={() => go({ new: '1' })}>
                New recipe
              </Button>
            </>
          )
        }
        banner={
          error && (
            <p className="k-t14 k-bad rc-error" role="alert">
              {error}
            </p>
          )
        }
      >
        {body()}
      </Page>
      {recipe && open === 'start' && (
        <StartRecipe
          recipe={recipe}
          projects={mine}
          home={home?.id ?? ''}
          busy={starting.busy}
          error={starting.error}
          onClose={() => setOpen('')}
          onStart={(order) => void pass().then((go) => (go ? starting.send(order) : undefined))}
        />
      )}
      {recipe && open === 'versions' && <RecipeVersions recipe={recipe} busy={busy} onRead={(v) => go({ recipe: recipe.id, ...(v === recipe.currentVersion ? {} : { version: String(v) }) })} onBack={(v) => back(recipe.id, v)} onClose={() => setOpen('')} />}
      {undo && (
        <Toast text={`“${undo.title}” is put away.`}>
          <Button onClick={() => void setAway(undo, false)}>Undo</Button>
        </Toast>
      )}
      {gate}
    </>
  )
}
