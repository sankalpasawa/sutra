import '../styles/recipes.css'
import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { draftFromText, recipeDraftFrom } from '../api/recipeDraft'
import { LIMITS, archiveRecipe, copyRecipe, revertRecipe } from '../api/recipes'
import type { RecipeCard, RecipeForm } from '../api/recipes'
import { whyNoStart } from '../api/orgTeams'
import { isArchivedTeam } from '../api/sections'
import { Button } from '../components/ui/Button'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { UndoToast } from '../components/ui/Toast'
import { useRecipeDetail, useRecipeList } from '../hooks/useRecipes'
import { useSectionsStore } from '../hooks/useSections'
import { useOwnProjects } from '../hooks/useOwnProjects'
import { Held } from './new/Held'
import { RecipeList } from './recipes/RecipeList'
import { RecipeReader } from './recipes/RecipeReader'
import { RecipeVersions } from './recipes/RecipeVersions'
import { StartRecipe } from './recipes/StartRecipe'
import { Writing } from './recipes/Writing'
import { BLANK, dropWords, freeNumber, keepRun, keepWords, newKey, useKeptWords } from './recipes/keptWords'
import { useRecipeStart } from './recipes/useRecipeStart'

const why = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.')

/** Recipes: work you can start again. The address says what is open: `?recipe=<id>[&version=<n>]`, `?edit=<id>`, `?new=<n>`. A finished run that is
 *  saved as a recipe arrives as a draft in the router state and opens in the editor. */
export function RecipesScreen(): ReactElement {
  const navigate = useNavigate()
  const { state: given } = useLocation()
  const [params, setParams] = useSearchParams()
  const { teams, alone, nameOf } = useOwnProjects()
  const { doc } = useSectionsStore()
  const list = useRecipeList(false)
  const away = useRecipeList(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<'' | 'start' | 'versions'>('')
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null)
  const [read, setRead] = useState<{ n: string; name: string; form: RecipeForm } | null>(null)
  const kept = useKeptWords()
  const starting = useRecipeStart()
  const file = useRef<HTMLInputElement>(null)

  const ready = list.status === 'ready' ? list : null
  const gone = away.status === 'ready' ? away.own : []
  const editing = params.get('edit')
  const writing = params.get('new')
  const asked = editing ?? params.get('recipe')
  const chosen = writing ? null : (asked ?? ready?.own[0]?.id ?? ready?.starters[0]?.id ?? null)
  const version = Number(params.get('version')) || null
  const detail = useRecipeDetail(chosen, editing ? null : version)
  const recipe = detail.status === 'ready' && detail.recipe.id === chosen ? detail.recipe : null

  // a finished run that was saved as a recipe: its draft moves into the editor, and out of the history entry
  useEffect(() => {
    const draft = recipeDraftFrom(given)
    if (!draft) return
    navigate(`/recipes?new=${keepRun(draft.form, draft.from || 'a finished run')}`, { replace: true, state: null })
  }, [given, navigate])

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
  const openFile = (picked: File): Promise<void> =>
    run(async () => {
      const text = await picked.text()
      if (text.length > LIMITS.markdown) throw new Error(`${picked.name} is too long for a recipe: the most is ${LIMITS.markdown.toLocaleString()} characters.`)
      const form = await draftFromText(text)
      const n = freeNumber()
      keepWords(newKey(n), { form, first: BLANK, from: '', text: '' })
      setRead({ n, name: picked.name, form })
      go({ new: n })
    })

  if (starting.held) return <Held made={starting.held.made} busy={starting.held.busy} onRetry={starting.retry} onStart={starting.start} />

  // the file that was opened is a draft of its own: it can be taken away for as long as nobody wrote in it
  const fresh = read && kept.get(newKey(read.n))
  const fileToast = read && fresh?.form === read.form && !fresh.text && (
    <UndoToast
      key={`file-${read.n}`}
      text={`“${read.name}” is open as a recipe that is not saved yet.`}
      onUndo={() => {
        dropWords(newKey(read.n))
        setRead(null)
        go({})
      }}
      onGone={() => setRead(null)}
    />
  )
  if ((writing || (editing && recipe)) && list.status !== 'off') {
    const at = editing ?? newKey(writing ?? '')
    return (
      <>
        <Writing
          key={at}
          at={at}
          recipe={editing ? recipe : null}
          teams={teams}
          onLeave={() => go(editing ? { recipe: editing } : {})}
          onSaved={(id) => {
            reload()
            go({ recipe: id })
          }}
        />
        {fileToast}
      </>
    )
  }

  const from = recipe?.origin ? teams.find((t) => t.name === recipe.origin && !isArchivedTeam(doc, t.id)) : undefined
  const mine = teams.filter((t) => t === from || (alone.includes(t) && !isArchivedTeam(doc, t.id))).map((t) => ({ id: t.id, name: nameOf(t), why: whyNoStart(t) }))
  const home = mine.find((t) => t.id === from?.id) ?? null
  const body = (): ReactElement => {
    if (list.status === 'loading') return <Waiting label="Loading the recipes" />
    if (list.status === 'error') return <Failed title="Your recipes could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={list.reload} />
    if (list.status === 'off' || !ready)
      return (
        <Nothing title="Recipes are switched off" text="This copy of Sutra Pro was started without them. They come on with the switch SUTRA_RECIPES_V1=1 when it starts." />
      )
    return (
      <div className="rc-split">
        <RecipeList own={ready.own} starters={ready.starters} away={gone} on={chosen ?? ''} kept={kept} onOpen={(id) => go({ recipe: id })} onWrite={(n) => go({ new: n })} onBack={(r: RecipeCard) => setAway(r, false)} />
        {recipe ? (
          <RecipeReader
            key={recipe.id}
            recipe={recipe}
            team={home}
            busy={busy}
            begun={kept.has(recipe.id)}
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
                  if (picked) void openFile(picked)
                }}
              />
              <Button look="ghost" icon="upload" disabled={busy} onClick={() => file.current?.click()}>
                Open a file
              </Button>
              <Button icon="plus" onClick={() => go({ new: freeNumber() })}>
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
          onStart={(order) => void starting.send(order)}
        />
      )}
      {recipe && open === 'versions' && <RecipeVersions recipe={recipe} busy={busy} onRead={(v) => go({ recipe: recipe.id, ...(v === recipe.currentVersion ? {} : { version: String(v) }) })} onBack={(v) => back(recipe.id, v)} onClose={() => setOpen('')} />}
      {undo && <UndoToast key={undo.id} text={`“${undo.title}” is put away.`} onUndo={() => void setAway(undo, false)} onGone={() => setUndo(null)} />}
      {fileToast}
      {starting.gate}
    </>
  )
}
