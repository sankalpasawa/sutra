import '../styles/recipes.css'
import type { ReactElement } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { Pagination } from '../components/ui/Pagination'
import { EMPTY_FORM, formFromRecipe, shortDate } from '../api/recipes'
import type { RecipeCard, RecipeForm } from '../api/recipes'
import { recipeDraftFrom } from '../api/recipeDraft'
import { pageSlice, usePagedList } from '../hooks/usePagedList'
import { useRecipeDetail, useRecipeList } from '../hooks/useRecipes'
import { BlankLine, RecipeView } from './recipes/RecipeView'
import { RecipeEditor, RecipeImport } from './recipes/RecipeEditor'

type Pane =
  | { kind: 'none' }
  | { kind: 'view'; id: string; version: number | null }
  | {
      kind: 'edit'
      id: string | null
      heading: string
      form: RecipeForm
      draft: boolean
      nextVersion: number | null
      /** Shown instead of the "read from your file" line, for a draft that came from elsewhere. */
      draftNote?: string
      /** Bumped for each fresh draft so a second one re-mounts the editor with its own words. */
      seq?: number
    }
  | { kind: 'import' }

/** The owner's recipes are listed this many to a page (the four starters always fit on one). */
const RECIPES_PER_PAGE = 25

const NEW_RECIPE: Pane = { kind: 'edit', id: null, heading: 'New recipe', form: EMPTY_FORM, draft: false, nextVersion: null }

function RecipeCardRow({ r, selected, onOpen }: { r: RecipeCard; selected: boolean; onOpen: (id: string) => void }): ReactElement {
  return (
    <li>
      <button
        type="button"
        className={`rcp-card${selected ? ' sel' : ''}`}
        aria-current={selected ? 'true' : undefined}
        onClick={() => onOpen(r.id)}
      >
        <span className="rcp-card-top">
          <span className="rcp-card-title">{r.title}</span>
          {r.kind === 'own' && <span className="rcp-ver">v{r.version}</span>}
        </span>
        {r.overview && (
          <span className="rcp-card-ov">
            <BlankLine text={r.overview} />
          </span>
        )}
        <span className="rcp-card-meta">
          {r.kind === 'starter' ? 'Ships with Sutra Pro' : r.updatedAt ? `Changed ${shortDate(r.updatedAt)}` : 'Yours'}
        </span>
      </button>
    </li>
  )
}

/** Recipes — the ways of working the owner saves and starts again (Devin parity DV-3). In the
 *  served app everything comes from /api/recipes: the owner's recipes (in use, or put away), the
 *  four starters that ship with Sutra Pro, each recipe's versions; writes are the owner's own
 *  presses. Starting one sends it as a request, planned and asked like any request. With the
 *  server's Recipes switch off it says so, and shows nothing else. */
export function RecipesScreen(): ReactElement {
  const [archived, setArchived] = useState(false)
  const list = useRecipeList(archived)
  const [pane, setPaneState] = useState<Pane>({ kind: 'none' })
  const viewing = pane.kind === 'view' ? pane : null
  const detail = useRecipeDetail(viewing?.id ?? null, viewing?.version ?? null)
  const dirty = useRef(false)
  const paneRef = useRef<HTMLElement>(null)
  const seq = useRef(0)
  const nextSeq = (): number => (seq.current += 1)

  /** A draft handed over by another screen ("Save as a recipe" on a finished project or run): the
   *  server already made it (POST /api/projects/{id}/save-as-recipe), nothing is saved yet, so it
   *  opens here in the editor prefilled and the owner keeps it with Save (POST /api/recipes). */
  const location = useLocation()
  const navigate = useNavigate()
  const incoming = useMemo(() => recipeDraftFrom(location.state), [location.state])
  const [draftFrom, setDraftFrom] = useState<string | null>(null)
  useEffect(() => {
    if (!incoming) return
    dirty.current = false
    setArchived(false) // a kept draft is in use
    setDraftFrom(incoming.from)
    setPaneState({
      kind: 'edit',
      id: null,
      heading: `New recipe from ${incoming.from}`,
      form: incoming.form,
      draft: true,
      nextVersion: null,
      draftNote: `This is a draft Sutra Pro wrote from ${incoming.from}. Read it, change what you like, then save it. Nothing is saved yet.`,
      seq: nextSeq(),
    })
    // The draft is in hand: clear it from the history entry so a reload or Back does not re-open it.
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, [incoming, navigate, location.pathname, location.search])

  /** Move to another pane; a form with unsaved words asks first. */
  const go = (next: Pane): void => {
    if (dirty.current && !window.confirm('Leave without saving? What you typed is not kept.')) return
    dirty.current = false
    setPaneState(next)
  }
  const onDirty = useCallback((d: boolean) => {
    dirty.current = d
  }, [])

  const paneKey =
    pane.kind === 'view'
      ? `view:${pane.id}:${pane.version ?? 'current'}`
      : pane.kind === 'edit'
        ? `edit:${pane.id ?? 'new'}:${pane.draft}:${pane.seq ?? 0}`
        : pane.kind
  useEffect(() => {
    const el = paneRef.current
    if (!el || paneKey === 'none') return
    el.scrollTop = 0
    el.focus({ preventScroll: true })
  }, [paneKey])

  const refresh = (): void => {
    list.reload()
    detail.reload()
  }
  const openRecipe = (id: string, version: number | null = null): void => go({ kind: 'view', id, version })

  const ready = list.status === 'ready'
  const own = ready ? list.own : []
  // Only the owner's own recipes can pass a page; the page is kept here (not in the address) and restarts at 1 when the
  // In use / Put away choice changes the rows.
  const paged = usePagedList({ total: ready ? own.length : null, defaultSize: RECIPES_PER_PAGE, mode: 'state', resetOn: [archived] })
  const starters = ready && !archived ? list.starters : []
  const openId = viewing?.id ?? (pane.kind === 'edit' ? pane.id : null)

  let body: ReactElement
  if (pane.kind === 'import') {
    body = (
      <RecipeImport
        onCancel={() => go({ kind: 'none' })}
        onDraft={(form) =>
          setPaneState({
            kind: 'edit',
            id: null,
            heading: 'New recipe from a file',
            form,
            draft: true,
            nextVersion: null,
            seq: nextSeq(),
          })
        }
      />
    )
  } else if (pane.kind === 'edit') {
    const back: Pane = pane.id ? { kind: 'view', id: pane.id, version: null } : { kind: 'none' }
    body = (
      <RecipeEditor
        key={paneKey}
        recipeId={pane.id}
        heading={pane.heading}
        initial={pane.form}
        draft={pane.draft}
        draftNote={pane.draftNote}
        nextVersion={pane.nextVersion}
        onDirty={onDirty}
        onCancel={() => go(back)}
        onSaved={(id) => {
          dirty.current = false
          setDraftFrom(null)
          if (!pane.id) setArchived(false) // a new recipe is in use
          setPaneState({ kind: 'view', id, version: null })
          refresh()
        }}
      />
    )
  } else if (pane.kind === 'view') {
    const r = detail.status === 'ready' ? detail.recipe : null
    const current = r && r.id === pane.id && (pane.version ?? r.currentVersion) === r.shownVersion ? r : null
    body = current ? (
      <RecipeView
        key={current.id}
        recipe={current}
        onClose={() => go({ kind: 'none' })}
        onOpen={(id, version) => {
          if (id !== current.id) setArchived(false) // a copy is in use
          openRecipe(id, version)
        }}
        onChanged={refresh}
        onEdit={() =>
          go({
            kind: 'edit',
            id: current.id,
            heading: `Change “${current.title}”`,
            form: formFromRecipe(current.title, current.body),
            draft: false,
            nextVersion: current.currentVersion + 1,
          })
        }
      />
    ) : detail.status === 'missing' ? (
      <div className="rcp-pane-state" role="alert">
        <h2 className="bric">That recipe is not here</h2>
        <p>It may have been a version that does not exist. Pick another one from the list.</p>
        <button type="button" className="btn" onClick={() => go({ kind: 'none' })}>
          Close
        </button>
      </div>
    ) : detail.status === 'error' ? (
      <div className="rcp-pane-state" role="alert">
        <h2 className="bric">This recipe could not load</h2>
        <p>Sutra Pro did not answer as expected. Try again in a moment.</p>
        <button type="button" className="btn" onClick={detail.reload}>
          Try again
        </button>
      </div>
    ) : (
      <div className="rcp-pane-state" role="status" aria-busy="true">
        Opening the recipe…
      </div>
    )
  } else {
    body = (
      <div className="rcp-pane-state rcp-pane-idle">
        <h2 className="bric">Pick a recipe</h2>
        <p>
          Open one to read its steps, start it or change it. A recipe is not a script: starting it writes a request in
          plain words, and Sutra Pro plans it and asks what it needs to, like anything else you ask.
        </p>
        <p>Starters ship with Sutra Pro and cannot be changed. Make a copy of one to make it yours.</p>
      </div>
    )
  }

  return (
    <div className="rcp">
      <div className="topbar rcp-top">
        <div>
          <h1 className="bric">Recipes</h1>
          <div className="sub">
            Ways of working you save and start again. Starting one sends it to Sutra Pro as a request in plain words,
            planned and asked about like any other.
          </div>
        </div>
        {list.status !== 'off' && (
          <div className="rcp-top-acts">
            <button type="button" className="btn" onClick={() => go({ kind: 'import' })} disabled={!ready}>
              <Icon name="file" size={15} />
              Read a file
            </button>
            <button type="button" className="btn primary" onClick={() => go(NEW_RECIPE)} disabled={!ready}>
              <Icon name="plus" size={15} />
              New recipe
            </button>
          </div>
        )}
      </div>

      {list.status === 'off' ? (
        <div className="rcp-off" role="status">
          <h2 className="bric">Recipes are switched off</h2>
          <p>
            This copy of Sutra Pro was started without Recipes, so there is nothing to show here. They come on with the{' '}
            <code>SUTRA_RECIPES_V1=1</code> switch when Sutra Pro starts.
          </p>
          {draftFrom && (
            <p className="rcp-note">
              The draft written from {draftFrom} cannot be kept while Recipes are switched off. Turn them on and save it
              again.
            </p>
          )}
        </div>
      ) : (
        <div className={`rcp-body${pane.kind === 'none' ? '' : ' has-pane'}`}>
          <aside className="rcp-list" aria-label="Your recipes and the starters">
            <div className="rcp-seg" role="group" aria-label="Which recipes">
              <button type="button" className={archived ? '' : 'on'} aria-pressed={!archived} onClick={() => setArchived(false)}>
                In use
              </button>
              <button type="button" className={archived ? 'on' : ''} aria-pressed={archived} onClick={() => setArchived(true)}>
                Put away
              </button>
            </div>

            {list.status === 'loading' && (
              <div className="rcp-loading" aria-busy="true" aria-label="Loading your recipes">
                <div className="rcp-skel" />
                <div className="rcp-skel" />
                <div className="rcp-skel" />
              </div>
            )}
            {list.status === 'error' && (
              <div className="rcp-list-state" role="alert">
                <p>Your recipes could not load right now.</p>
                <button type="button" className="btn" onClick={list.reload}>
                  Try again
                </button>
              </div>
            )}

            {ready && (
              <>
                <div className="rcp-grouphd">
                  <h2 className="bric" tabIndex={-1} data-paged-heading>
                    {archived ? 'Put away' : 'Yours'}
                  </h2>
                  <span className="rcp-n">{own.length}</span>
                </div>
                {own.length > 0 ? (
                  <ul className="rcp-cards" aria-label={archived ? 'Recipes put away' : 'Your recipes'}>
                    {pageSlice(own, paged).map((r) => (
                      <RecipeCardRow key={r.id} r={r} selected={r.id === openId} onOpen={(id) => openRecipe(id)} />
                    ))}
                  </ul>
                ) : (
                  <p className="rcp-empty">
                    {archived
                      ? 'Nothing is put away. A recipe you put away waits here until you bring it back.'
                      : 'You have no recipes yet. Make one, read one from a file, or copy a starter below.'}
                  </p>
                )}
                <Pagination list={paged} label={archived ? 'Recipes put away' : 'Your recipes'} />
                {starters.length > 0 && (
                  <>
                    <div className="rcp-grouphd">
                      <h2 className="bric">Starters</h2>
                      <span className="rcp-n">{starters.length}</span>
                    </div>
                    <ul className="rcp-cards" aria-label="Starter recipes">
                      {starters.map((r) => (
                        <RecipeCardRow key={r.id} r={r} selected={r.id === openId} onOpen={(id) => openRecipe(id)} />
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </aside>

          <section className="rcp-pane" ref={paneRef} tabIndex={-1} aria-label="Recipe">
            <div className="rcp-pane-inner">{body}</div>
          </section>
        </div>
      )}
    </div>
  )
}
