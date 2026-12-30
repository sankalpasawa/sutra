import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { fetchAllLinks } from '../../api/vault'
import type { NoteKind } from '../../api/vault'
import { Button } from '../../components/ui/Button'
import { FindBox, Select } from '../../components/ui/controls'
import { GroupHead } from '../../components/ui/lists'
import { Page } from '../../components/ui/Page'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { useBox } from '../../hooks/useBox'
import type { useVault } from '../../hooks/useVault'
import { vaultRoute } from '../../lib/routes'
import { NoteScene } from '../../three/notes/NoteScene'
import type { NoteControls } from '../../three/notes/NoteScene'
import { wholeMap } from '../../three/notes/noteMap'
import { useRead } from '../../hooks/useRead'
import { several } from '../../lib/words'
import { degree, drawn, lit, wholeWords } from './whole'
import type { VaultMap } from '../../lib/vaultMap'
import { KIND_WORD } from './words'

/** The cards at the right need this much of the page; on a narrower one they stand under the picture. */
const CARDS = 352, NARROW = 860
/** So many notes a list shows at first, and as many more with each press. */
const LISTED = 60

interface Row {
  path: string
  name: string
  where?: string
}
function Rows({ rows, picked, onPick, onLight }: { rows: readonly Row[]; picked: string; onPick: (path: string) => void; onLight?: (path: string) => void }): ReactElement {
  const [shown, setShown] = useState(LISTED), left = rows.length - shown
  return (
    <ul className="vt-rows">
      {rows.slice(0, shown).map((r) => (
        <li key={r.path}>
          <button type="button" className="vt-row" aria-current={r.path === picked || undefined} title={r.where ? `${r.name}, ${r.where}` : r.name} onClick={() => onPick(r.path)} onPointerEnter={() => onLight?.(r.path)} onPointerLeave={() => onLight?.('')} onFocus={() => onLight?.(r.path)} onBlur={() => onLight?.('')}>
            <span className="k-gr k-ell">{r.name}</span>
            {r.where && <small className="k-ell">{r.where}</small>}
          </button>
        </li>
      ))}
      {left > 0 && (
        <li>
          <button type="button" className="vt-row more" onClick={() => setShown(shown + LISTED)}>{`Show ${Math.min(LISTED, left)} more, ${left.toLocaleString('en-US')} left`}</button>
        </li>
      )}
    </ul>
  )
}

/** What stands in the place of the picture; `onShown` is told when it comes and when it goes. */
function Instead({ onShown, children }: { onShown: (shown: boolean) => void; children: ReactNode }): ReactElement {
  useEffect(() => {
    onShown(true)
    return () => onShown(false)
  }, [onShown])
  return <div className="vt-byplace">{children}</div>
}

const NO_LINKS: Array<readonly [string, string]> = []

/** Every note as a point and every link as a line: a circle for each project, and beside them what you picked and what nobody links to. */
export function WholeVault({ map, status, error, again, picked, onPick, onRead }: { picked: string; onPick: (path: string) => void; onRead: (path: string) => void } & ReturnType<typeof useVault>): ReactElement {
  const { read, again: linksAgain } = useRead(fetchAllLinks, 'links')
  const [text, setText] = useState(''), [listed, setListed] = useState(false)
  // with very many notes the server does not send the links one by one: then nothing is said about them
  const known = read.status === 'ready' && read.data !== null, links = read.status === 'ready' ? (read.data ?? NO_LINKS) : null
  const retry = (): void => (again(), linksAgain())
  const sets = useMemo(() => (map && links ? drawn(map, links) : []), [map, links])
  const failed = status === 'failed' || read.status === 'failed'
  return (
    <Page
      label="How the notes connect"
      crumbs={[{ label: 'Vault', to: vaultRoute({ note: picked }) }]}
      title="How the notes connect"
      flush
      fixed
      actions={sets.length > 0 && !failed ? <FindBox label="Find a note" width={220} value={text} onChange={setText} /> : undefined}
      h1={map && links && sets.length > 0 ? wholeWords(map, sets, known ? links : null) : 'How the notes connect'}
      sub={listed ? 'Every note, by the project it was written in.' : known || !links ? 'A dot is a note. A line inside a circle links two notes of one project; a stronger line crosses between projects.' : 'A dot is a note. There are too many of them to draw the links between them.'}
    >
      {failed ? (
        <Failed title="The links could not be read" error={read.status === 'failed' ? read.error : error} onRetry={retry} />
      ) : !map || !links ? (
        <Waiting label="Loading the notes and their links" />
      ) : sets.length === 0 ? (
        <Nothing title="Nothing is written down yet" text="Every note that a team writes becomes a dot here, and every link between two notes a line." />
      ) : (
        <Drawn map={map} links={links} known={known} onList={setListed} sets={sets} text={text} picked={picked} onPick={onPick} onRead={onRead} />
      )}
    </Page>
  )
}

function Drawn({ map, links, known, onList, sets, text, picked, onPick, onRead }: { map: VaultMap; links: Array<readonly [string, string]>; known: boolean; onList: (shown: boolean) => void; sets: ReturnType<typeof drawn>; text: string; picked: string; onPick: (path: string) => void; onRead: (path: string) => void }): ReactElement {
  const [box, size] = useBox<HTMLDivElement>(), controls = useRef<NoteControls>(null)
  const [place, setPlace] = useState(''), [kind, setKind] = useState<NoteKind | ''>('')
  const picture = useMemo(() => wholeMap(sets, links), [sets, links])
  const found = useMemo(() => lit(map, sets, { text, place, kind }), [map, sets, text, place, kind])
  const bright = useMemo(() => found && new Set(found.map((f) => f.path)), [found])
  const alone = useMemo(() => {
    if (!known) return []
    const linked = new Set(links.flat())
    return sets.flatMap((s) => s.notes.filter((n) => !linked.has(n.path)).map((n) => ({ path: n.path, name: n.name, where: s.name })))
  }, [sets, links, known])
  const kinds = useMemo(() => [...new Set(sets.flatMap((s) => s.notes.map((n) => map.at.get(n.path)!.note.kind)))], [map, sets])
  const w = size?.w ?? 0, h = size?.h ?? 0, wide = w >= NARROW
  const inset = useMemo(() => ({ left: wide ? Math.max(12, Math.min(100, w - CARDS - h)) : 12, right: wide ? CARDS : 12, top: 22, bottom: wide ? 34 : w < 560 ? 106 : 64 }), [wide, w, h])
  const at = map.at.get(picked), mine = at && degree(links, picked), all = sets.reduce((n, s) => n + s.notes.length, 0)
  const light = (path: string): void => controls.current?.light(path)

  // without the picture every note is here as well, by the project it stands in
  const list = (
    <Instead onShown={onList}>
      {sets.map((s) => {
        const rows = s.notes.filter((n) => !bright || bright.has(n.path))
        return rows.length === 0 ? null : (
          <section key={s.id} aria-label={s.name}>
            <GroupHead n={rows.length}>{s.name}</GroupHead>
            <Rows rows={rows} picked={picked} onPick={onPick} />
          </section>
        )
      })}
    </Instead>
  )
  return (
    <div className={`vt-whole${wide ? '' : ' narrow'}`}>
      <div className="vt-picture" ref={box}>
        {size && size.w > 0 && (
          <NoteScene map={picture} label={`${several(all, 'note')} in ${several(sets.length, 'circle')}${known ? `, and ${several(links.length, 'link')} between them` : ''}`} width={size.w} height={size.h} inset={inset} picked={picked} lit={bright} onNote={onPick} fallback={list} controls={controls} />
        )}
        <div className="vt-filter">
          <Select small width={170} label="Project" value={place} onChange={setPlace} options={[{ value: '', label: 'Every project' }, ...sets.map((s) => ({ value: s.id, label: s.name }))]} />
          {kinds.length > 1 && <Select small width={150} label="Kind of note" value={kind} onChange={setKind} options={[{ value: '' as const, label: 'Every kind' }, ...kinds.map((k) => ({ value: k, label: KIND_WORD[k] }))]} />}
        </div>
      </div>
      <div className="vt-cards">
        {at && mine && (
          <section className="k-cd" aria-label="The note you picked">
            <h2 className="k-t16 k-wrap">{at.note.name}</h2>
            <p>{!known ? `${at.place.name}.` : `${at.place.name}. ${mine.all === 0 ? 'Linked with no other note.' : `Linked with ${several(mine.all, 'note')}${mine.from ? `, and ${mine.from} ${mine.from === 1 ? 'points' : 'point'} to it` : ''}.`}`}</p>
            <div className="k-row"><Button look="primary" onClick={() => onRead(picked)}>Read it</Button></div>
          </section>
        )}
        {found ? (
          <section className="k-cd list" aria-label="Notes found">
            <h2 className="k-t14 k-b6">{found.length ? `${several(found.length, 'note')} found` : 'No note is called that'}</h2>
            <Rows rows={found} picked={picked} onPick={onPick} onLight={light} />
          </section>
        ) : (
          alone.length > 0 && (
            <section className="k-cd list" aria-label="Notes without a link">
              <h2 className="k-t14 k-b6">Notes without a link</h2>
              <p className="k-t13 k-m">Nobody finds these from another note.</p>
              <Rows rows={alone} picked={picked} onPick={onPick} onLight={light} />
            </section>
          )
        )}
      </div>
    </div>
  )
}
