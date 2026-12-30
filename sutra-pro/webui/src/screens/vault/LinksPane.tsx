import { useMemo } from 'react'
import type { ReactElement } from 'react'
import type { NoteLink, NoteLinks } from '../../api/vault'
import { Button, LinkButton } from '../../components/ui/Button'
import { NoteScene } from '../../three/notes/NoteScene'
import { starMap } from '../../three/notes/noteMap'
import type { Heads } from '../../hooks/useHeads'

/** The small picture: its size, and how many notes stand around the one that is open. */
const WIDE = 284, HIGH = 208, AROUND = 8
const NO_INSET = { left: 0, right: 0, top: 0, bottom: 0 }

function Rows({ title, links, onOpen }: { title: string; links: readonly NoteLink[]; onOpen: (path: string) => void }): ReactElement {
  return (
    <section>
      <h2>
        {title} <span className="k-num">{links.length}</span>
      </h2>
      <ul>
        {links.map((l) => (
          <li key={l.path}>
            <button type="button" className="vt-to" onClick={() => onOpen(l.path)}>
              <span className="k-b5 k-wrap">{l.name}</span>
              {l.quote && <span className="k-t13 k-m k-wrap">{`“${l.quote}”`}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** What the open note is linked with: as a picture, then the notes that point here and those it points to; last what stands in it. */
export function LinksPane({ self, links, heads, wholeTo, onOpen, onRetry }: { self: { path: string; name: string }; links: NoteLinks | null | undefined; heads: Heads; wholeTo: string; onOpen: (path: string) => void; onRetry: () => void }): ReactElement {
  const near = useMemo(() => (links ? [...links.to, ...links.from.filter((f) => !links.to.some((t) => t.path === f.path))] : []), [links])
  const { path, name } = self
  const star = useMemo(() => starMap({ path, name }, near.slice(0, AROUND), HIGH / 2, 74), [path, name, near])
  return (
    <div className="vt-links" role="complementary" aria-label="What it is linked with">
      <section>
        <div className="k-row vt-linked">
          <h2 className="k-gr">Linked with</h2>
          <LinkButton look="ghost" small to={wholeTo}>See them all</LinkButton>
        </div>
        {links === null ? (
          <p className="vt-say" role="alert">
            Its links could not be read. <Button look="ghost" small onClick={onRetry}>Try again</Button>
          </p>
        ) : links === undefined ? null : near.length === 0 ? (
          <p className="vt-say">No other note. A link is a name in double brackets, which a team writes when one note needs another.</p>
        ) : (
          <div className="vt-star">
            <NoteScene still map={star} width={WIDE} height={HIGH} inset={NO_INSET} label={`${name} and ${near.length === 1 ? 'the note it is' : `the ${near.length} notes it is`} linked with`} onNote={(id) => id && id !== path && onOpen(id)} fallback={null} />
          </div>
        )}
        {near.length > AROUND && <p className="vt-say">{`${near.length - AROUND} more stand in the lists below.`}</p>}
      </section>
      {links && links.from.length > 0 && <Rows title="Notes that point here" links={links.from} onOpen={onOpen} />}
      {links && links.to.length > 0 && <Rows title="It points to" links={links.to} onOpen={onOpen} />}
      {heads.list.length > 1 && (
        <nav aria-label="In this note">
          <h2>In this note</h2>
          {heads.list.map(({ text }, i) => (
            <button key={i} type="button" className="vt-head k-ell" title={text} onClick={() => heads.go(i)}>{text}</button>
          ))}
        </nav>
      )}
    </div>
  )
}
