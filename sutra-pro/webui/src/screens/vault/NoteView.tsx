import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode, RefObject } from 'react'
import { Link } from 'react-router-dom'
import { fetchRunMap } from '../../api/runMap'
import type { NoteText } from '../../api/vault'
import { Markdown } from '../../components/chat/markdown'
import { Marked } from '../../components/ui/Marked'
import { Failed, Waiting } from '../../components/ui/States'
import { teamRoute } from '../../lib/routes'
import { parseNote } from '../../lib/wikilinks'
import { bodyOf, inRun, isFlow, writtenWords } from './words'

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

/** The name of the workflow that wrote a note, from the map of its run: the note itself has only the number. '' until it is known. */
function useFlowName(note: NoteText | null | undefined): string {
  const team = note?.team?.id ?? '', run = note?.run?.id ?? '', by = note && isFlow(note.by) && team && run ? note.by : ''
  const [found, setFound] = useState({ of: '', name: '' }), of = `${team}/${run}/${by}`
  useEffect(() => {
    if (!by) return
    let alive = true
    fetchRunMap(team, run).then((m) => alive && setFound({ of, name: m?.workflows.find((w) => w.id.toLowerCase() === by.toLowerCase())?.name ?? '' }), () => undefined)
    return () => {
      alive = false
    }
  }, [team, run, by, of])
  return found.of === of ? found.name : ''
}

/** One note, whole. `note` is undefined while it is on its way and null when it could not be read; `gone`: because it is not there any more. */
export function NoteView({ note, gone, article, words, notice, onLink, onRetry }: { note: NoteText | null | undefined; gone: boolean; article: RefObject<HTMLElement>; words: readonly string[]; notice: string; onLink: (name: string) => void; onRetry: () => void }): ReactElement {
  const body = useMemo(() => (note ? bodyOf(note.text, note.name) : ''), [note])
  const draw = useCallback((s: string) => noteText(s, words, onLink), [words, onLink])
  const top = useRef<HTMLDivElement>(null), flow = useFlowName(note)
  useEffect(() => {
    if (top.current) top.current.scrollTop = 0
  }, [note?.path])
  if (note === undefined) return <div className="vt-note"><Waiting label="Opening the note" /></div>
  if (gone) return <div className="vt-note"><Failed title="This note is not here any more" text="Its file was moved or deleted after it was written." /></div>
  if (note === null) return <div className="vt-note"><Failed title="This note could not be opened" text="Sutra Pro did not answer. Nothing is lost." onRetry={onRetry} /></div>
  const line = writtenWords(note, flow)
  return (
    <div className="vt-note md-note" ref={top}>
      {notice && <p className="vt-notice" role="status">{notice}</p>}
      <article className="k-pr" ref={article}>
        <h1 tabIndex={-1} title={`The file: ${inRun(note.path)}`}><Marked text={note.name} words={words} /></h1>
        <p className="vt-by">
          {line}
          {note.team?.id && (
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
