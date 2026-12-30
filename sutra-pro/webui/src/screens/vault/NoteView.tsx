import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode, RefObject } from 'react'
import { Link } from 'react-router-dom'
import type { NoteText } from '../../api/vault'
import { Markdown } from '../../components/chat/markdown'
import { Marked } from '../../components/ui/Marked'
import { Failed, Waiting } from '../../components/ui/States'
import { teamRoute } from '../../lib/routes'
import { parseNote } from '../../lib/wikilinks'
import { bodyOf, writtenWords } from './words'

/** A plain run of a note's text: `[[links]]` can be pressed, a tag is quiet, and the words of the search are marked. */
function noteText(text: string, words: readonly string[], onLink: (name: string) => void): ReactNode {
  return parseNote(text).map((tok, i) => {
    if (tok.type === 'text') return <Marked key={i} text={tok.value} words={words} />
    if (tok.type === 'tag') return <span key={i} className="k-m">{tok.value}</span>
    return (
      <button key={i} type="button" className="vt-link" onClick={() => onLink(tok.target)}>
        <Marked text={tok.alias} words={words} />
      </button>
    )
  })
}

export interface Heads {
  names: string[]
  go: (i: number) => void
}
/** The headings of the note as it stands on the page, and the way to each. */
export function useHeads(article: RefObject<HTMLElement>, body: string | undefined): Heads {
  const [names, setNames] = useState<string[]>([])
  const find = useCallback((): HTMLElement[] => Array.from(article.current?.querySelectorAll<HTMLElement>('.md-h') ?? []), [article])
  useEffect(() => setNames(find().map((h) => (h.textContent ?? '').trim())), [find, body])
  const go = useCallback(
    (i: number): void => {
      const h = find()[i]
      if (!h) return
      h.tabIndex = -1
      h.scrollIntoView?.({ block: 'start' })
      h.focus({ preventScroll: true })
    },
    [find],
  )
  return { names, go }
}

/** One note, whole. `note` is undefined while it is on its way and null when it could not be read. */
export function NoteView({ note, article, words, notice, onLink, onRetry }: { note: NoteText | null | undefined; article: RefObject<HTMLElement>; words: readonly string[]; notice: string; onLink: (name: string) => void; onRetry: () => void }): ReactElement {
  const body = useMemo(() => (note ? bodyOf(note.text, note.name) : ''), [note])
  const draw = useCallback((s: string) => noteText(s, words, onLink), [words, onLink])
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (top.current) top.current.scrollTop = 0
  }, [note?.path])
  if (note === undefined) return <div className="vt-note"><Waiting label="Opening the note" /></div>
  if (note === null) return <div className="vt-note"><Failed title="This note could not be opened" text="It may have been put away since, or Sutra Pro did not answer." onRetry={onRetry} /></div>
  const line = writtenWords(note)
  return (
    <div className="vt-note" ref={top}>
      {notice && <p className="vt-notice" role="status">{notice}</p>}
      <article className="k-pr" ref={article}>
        <h1 tabIndex={-1}><Marked text={note.name} words={words} /></h1>
        <p className="vt-by">
          {line}
          {note.kind !== 'note' && note.team && note.team.id && (
            <>
              {line ? ', in ' : 'In '}
              <Link to={teamRoute(note.team.id, { run: note.run?.id })} title={note.run?.title}>{note.team.name}</Link>
            </>
          )}
          {note.kind === 'note' && <> <Link to="/settings?group=notes">Change it</Link></>}
        </p>
        {body.trim() ? <Markdown className="md-doc" text={body} renderText={draw} /> : <p className="k-m">There is nothing in it.</p>}
        {note.cut && <p className="k-m k-t13">The note goes on. Only its first part is shown here.</p>}
      </article>
    </div>
  )
}
