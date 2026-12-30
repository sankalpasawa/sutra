import '../styles/vault.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { showArtifactInFolder } from '../api/catalog'
import { ApiError } from '../api/client'
import { SEARCH_MAX, fetchLinks, fetchNote, resolveLink } from '../api/vault'
import { Button, LinkButton } from '../components/ui/Button'
import { FindBox } from '../components/ui/controls'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { useSaid } from '../components/ui/useSaid'
import { useVault } from '../hooks/useVault'
import { vaultRoute } from '../lib/routes'
import { useRead } from './team/side/useRead'
import { several } from './team/side/words'
import { HitsPane } from './vault/HitsPane'
import { LinksPane } from './vault/LinksPane'
import { NoteView, useHeads } from './vault/NoteView'
import { TreePane } from './vault/TreePane'
import { WholeVault } from './vault/WholeVault'
import { useSearch } from './vault/useSearch'
import { inRun } from './vault/words'

const FIND = 'Find in every note'

/** What the teams wrote down: every note in a tree, the open one beside it, and what it is linked with. `note=` is the open note, `q=` what is
 *  searched, `view=links` the picture of all of them. */
export function VaultScreen(): ReactElement {
  const [params, setParams] = useSearchParams()
  const path = params.get('note') ?? '', q = params.get('q') ?? '', whole = params.get('view') === 'links'
  const { status, map, error, again } = useVault()
  const go = useCallback(
    (to: Partial<Record<'note' | 'q' | 'view', string>>, replace = false) =>
      setParams((was) => {
        const next = new URLSearchParams(was)
        for (const [k, v] of Object.entries(to)) if (v) next.set(k, v)
          else next.delete(k)
        return next
      }, { replace }),
    [setParams],
  )
  const open = useCallback((note: string) => go({ note }), [go])
  if (whole) return <WholeVault map={map} status={status} error={error} again={again} picked={path} onPick={open} onRead={(note) => go({ note, view: '' })} />
  return <Notes path={path} q={q} map={map} status={status} error={error} again={again} go={go} />
}

type Vault = ReturnType<typeof useVault>
function Notes({ path, q, map, status, error, again, go }: { path: string; q: string; go: (to: Partial<Record<'note' | 'q', string>>, replace?: boolean) => void } & Vault): ReactElement {
  const { said, say } = useSaid(), [notice, setNotice] = useState('')
  const search = useSearch(q), words = useMemo(() => (search.answered ? [search.answered] : []), [search.answered])
  // what an older address gave is never shown under a newer one
  const { read, again: noteAgain } = useRead(async () => (path ? await fetchNote(path).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return 'gone' as const
    throw e
  }) : null), path, path)
  const { read: linked, again: linksAgain } = useRead(async () => ({ path, links: path ? await fetchLinks(path).catch(() => null) : null }), path)
  const got = read.status === 'ready' ? read.data : undefined, gone = got === 'gone', note = got === 'gone' ? null : got
  const links = linked.status === 'ready' && linked.data.path === path ? linked.data.links : undefined
  const article = useRef<HTMLElement>(null), heads = useHeads(article, note?.text)

  const from = useRef(path)
  from.current = path
  useEffect(() => setNotice(''), [path])
  const open = useCallback((note: string) => go({ note }), [go])
  const follow = useCallback(
    (name: string): void => {
      const here = from.current, late = (): boolean => from.current !== here
      resolveLink(name, here).then(
        (to) => !late() && (to ? open(to) : setNotice(`“${name}” is not a note.`)),
        () => !late() && setNotice(`No note is called “${name}”.`),
      )
    },
    [open],
  )
  const folder = async (): Promise<void> => {
    if (!note?.team || !note.run) return
    const answer = await showArtifactInFolder(note.team.id, inRun(note.path), note.run.id).catch(() => ({ ok: false, error: '' }))
    if (!answer.ok) say(answer.error || 'The folder could not be opened.')
  }

  const inFolder = Boolean(note && note.kind === 'artifact' && note.team?.id && note.run?.id)
  const empty = map !== null && map.places.length === 0
  const everyNote = useMemo(() => (map ? map.places.reduce((n, p) => n + p.notes.filter((x) => !x.gone).length, 0) : 0), [map])
  const wholeTo = vaultRoute({ note: path, view: 'links' })
  const middle = (): ReactElement => {
    if (path) return <NoteView note={note} failed={read.status === 'failed' ? read : null} gone={gone} article={article} words={words} notice={notice} onLink={follow} onRetry={noteAgain} />
    return (
      <div className="vt-note">
        {map ? (
          <div className="k-pr">
            <h1 tabIndex={-1}>What your teams wrote down.</h1>
            <p className="vt-by">{`${several(everyNote, 'plan, report or rule', 'plans, reports and rules')}. Open one at the left, or find words in all of them.`}</p>
          </div>
        ) : (
          <Waiting label="Loading the notes" />
        )}
      </div>
    )
  }
  return (
    <Page
      label="Vault"
      title="Vault"
      flush
      fixed
      actions={
        <>
          {inFolder && <Button look="ghost" icon="folder" title="The notes are plain files on this computer" onClick={() => void folder()}>Open the folder</Button>}
          {!empty && <LinkButton icon="nest" to={wholeTo}>See how they connect</LinkButton>}
        </>
      }
    >
      {status === 'failed' ? (
        <Failed title="The Vault could not be read" error={error} onRetry={again} />
      ) : empty ? (
        <Nothing title="Nothing is written down yet" text="Every plan, report and rule that a team writes while it works is kept here, and the notes link to each other." />
      ) : (
        <div className={`vt${path ? ' has-note' : ''}`}>
          <nav className="vt-side" aria-label="Notes">
            <div className="vt-find">
              <FindBox label={FIND} value={q} maxLength={SEARCH_MAX} onChange={(v) => go({ q: v }, true)} onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.preventDefault(); go({ q: '' }, true) } }} />
            </div>
            {q.trim() ? <HitsPane search={search} map={map} picked={path} onOpen={open} /> : map ? <TreePane map={map} picked={path} onOpen={open} /> : <Waiting rows={8} label="Loading the notes" />}
          </nav>
          <div className="vt-main">
            {path && <Button className="vt-back" look="ghost" icon="back" onClick={() => go({ note: '' })}>Every note</Button>}
            {middle()}
            {path && note !== null && <LinksPane self={{ path, name: note?.name ?? map?.at.get(path)?.note.name ?? '' }} links={links} heads={heads} wholeTo={wholeTo} onOpen={open} onRetry={linksAgain} />}
          </div>
        </div>
      )}
      {said}
    </Page>
  )
}
