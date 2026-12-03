import type { ReactElement, ReactNode } from 'react'
import type { VaultChip, VaultNote } from '../../api/types'
import { Icon } from '../../components/ui/Icon'
import { parseNote, slugifyTarget } from '../../lib/wikilinks'

/** Inline text with [[wikilinks]] (clickable) and #tags. */
function Inline({ text, onNavigate }: { text: string; onNavigate: (id: string) => void }): ReactElement {
  return (
    <>
      {parseNote(text).map((tok, i) => {
        if (tok.type === 'text') return <span key={i}>{tok.value}</span>
        if (tok.type === 'tag') return (
          <span key={i} className="vtag">
            {tok.value}
          </span>
        )
        return (
          <button key={i} type="button" className="wl" onClick={() => onNavigate(slugifyTarget(tok.target))}>
            {tok.alias}
          </button>
        )
      })}
    </>
  )
}

/** Markdown-lite body: ## headings, - lists, #tag lines, paragraphs. */
function NoteBody({ body, onNavigate }: { body: string; onNavigate: (id: string) => void }): ReactElement {
  const lines = body.split('\n')
  const blocks: ReactNode[] = []
  let list: string[] = []
  const flush = (key: string): void => {
    if (list.length > 0) {
      const items = list
      blocks.push(
        <ul key={key}>
          {items.map((li, i) => (
            <li key={i}>
              <Inline text={li} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>,
      )
      list = []
    }
  }
  lines.forEach((line, i) => {
    const t = line.trim()
    if (t.startsWith('## ')) {
      flush(`l${i}`)
      blocks.push(
        <h2 key={i} className="bric">
          {t.slice(3)}
        </h2>,
      )
    } else if (t.startsWith('- ')) {
      list.push(t.slice(2))
    } else if (t === '') {
      flush(`l${i}`)
    } else if (/^#\S/.test(t)) {
      flush(`l${i}`)
      blocks.push(
        <p key={i} className="vtags">
          <Inline text={t} onNavigate={onNavigate} />
        </p>,
      )
    } else {
      flush(`l${i}`)
      blocks.push(
        <p key={i}>
          <Inline text={t} onNavigate={onNavigate} />
        </p>,
      )
    }
  })
  flush('lend')
  return <>{blocks}</>
}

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

/** The note reader: breadcrumbs + Open graph, frontmatter chips, and the rendered
 *  note with working [[wikilinks]]. */
export function NoteReader({
  note,
  onOpenGraph,
  onNavigate,
}: {
  note: VaultNote
  onOpenGraph: () => void
  onNavigate: (id: string) => void
}): ReactElement {
  return (
    <section className="vreader">
      <div className="vreader-top">
        <span className="vcrumbs">
          {note.crumb} / <b>{note.id}.md</b>
        </span>
        <span className="vsp" />
        <button type="button" className="gbtn" onClick={onOpenGraph}>
          <Icon name="vault" size={15} />
          Open graph
        </button>
      </div>
      <div className="vreader-body">
        <article className="vdoc">
          <div className="vfm">
            {note.chips.map((c, i) => (
              <Chip key={i} chip={c} />
            ))}
          </div>
          <h1 className="bric">{note.title}</h1>
          <p className="vlede">{note.lede}</p>
          <NoteBody body={note.body} onNavigate={onNavigate} />
        </article>
      </div>
    </section>
  )
}
