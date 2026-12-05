import { useCallback } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { VaultChip } from '../../api/types'
import { Markdown } from '../../components/chat/markdown'
import { Icon } from '../../components/ui/Icon'
import type { VaultNoteState } from '../../hooks/useVault'
import { parseNote } from '../../lib/wikilinks'

function Chip({ chip }: { chip: VaultChip }): ReactElement {
  if (chip.tone === 'type') return <span className="vchip type">{chip.label}</span>
  if (chip.tone === 'agent') {
    return (
      <span className="vchip">
        <span className="vwho sm" style={{ background: chip.color }}>
          {chip.initials}
        </span>
        {chip.label}
      </span>
    )
  }
  return <span className="vchip">{chip.label}</span>
}

/** A plain-text run of a note: `[[wikilinks]]` become buttons and `#tags` are marked; the rest is text. (Code is never passed here.) */
function noteText(text: string, onWikilink: (target: string) => void): ReactNode {
  return parseNote(text).map((tok, i) => {
    if (tok.type === 'text') return tok.value
    if (tok.type === 'tag')
      return (
        <span key={i} className="vtag">
          {tok.value}
        </span>
      )
    return (
      <button key={i} type="button" className="wl" onClick={() => onWikilink(tok.target)}>
        {tok.alias}
      </button>
    )
  })
}

/** The note reader: the breadcrumb and Open graph, the frontmatter chips, and the note drawn by the one markdown renderer, with
 *  working [[wikilinks]] (D532). Nothing is selected for you: with no `id` it says so. */
export function NoteReader({
  id,
  state,
  notice,
  onOpenGraph,
  onWikilink,
}: {
  id: string
  state: VaultNoteState
  /** A sentence about the last link that could not be followed. */
  notice: string
  onOpenGraph: () => void
  /** The name a `[[wikilink]]` carries; the screen resolves it to a note. */
  onWikilink: (target: string) => void
}): ReactElement {
  const note = state.note
  const renderText = useCallback((s: string) => noteText(s, onWikilink), [onWikilink])

  let main: ReactElement
  if (!id) {
    main = (
      <div className="vempty">
        <h2 className="bric">Pick a note</h2>
        <p>Choose one from the tree, or search the vault.</p>
      </div>
    )
  } else if (state.status === 'error') {
    main = (
      <div className="vempty" role="alert">
        <h2 className="bric">This note could not be opened</h2>
        <p>{state.error}</p>
      </div>
    )
  } else if (!note) {
    main = (
      <p className="vempty" role="status">
        Opening the note…
      </p>
    )
  } else {
    main = (
      <article className="vdoc">
        <div className="vfm">
          {note.chips.map((c, i) => (
            <Chip key={i} chip={c} />
          ))}
        </div>
        <h1 className="bric">{note.title}</h1>
        {note.lede !== '' && (
          <div className="vlede">
            <Markdown text={note.lede} renderText={renderText} />
          </div>
        )}
        <Markdown text={note.body} className="md-doc" renderText={renderText} />
      </article>
    )
  }

  return (
    <section className="vreader">
      <div className="vreader-top">
        <span className="vcrumbs">
          {note && (
            <>
              {note.crumb !== '' && `${note.crumb} / `}
              <b>{note.id}</b>
            </>
          )}
        </span>
        <span className="vsp" />
        <button type="button" className="gbtn" onClick={onOpenGraph}>
          <Icon name="vault" size={14} />
          Open graph
        </button>
      </div>
      {notice !== '' && (
        <p className="vnotice" role="status">
          {notice}
        </p>
      )}
      <div className="vreader-body">{main}</div>
    </section>
  )
}
