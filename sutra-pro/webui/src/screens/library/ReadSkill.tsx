import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchSkillText } from '../../api/skillDetail'
import type { SkillVersion } from '../../api/skillDetail'
import { Markdown } from '../../components/chat/markdown'
import { IconButton } from '../../components/ui/Button'
import { Page } from '../../components/ui/Page'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { Select } from '../../components/ui/controls'
import { useSaid } from '../../components/ui/useSaid'
import { libraryRoute } from '../../lib/routes'
import { when } from '../../lib/when'
import { useRead } from '../team/side/useRead'
import { readRoute, readSkill } from './SkillPanel'
import { libraryEntry } from './libraryParams'
import type { LibraryEntry } from './libraryParams'
import { Part } from './pieces'
import { skillTitle, sourceWords } from './words'

/** The text without its own title, which stands over it already. */
const bodyOf = (text: string): string => text.replace(/^\s*#\s+[^\n]*\n/, '')

/** A skill, whole, as a builder reads it: its text, what is on the page, and where each version came from. */
export function ReadSkill({ entry }: { entry: LibraryEntry }): ReactElement {
  const navigate = useNavigate()
  const { said, say } = useSaid()
  const { read, again } = useRead(() => readSkill(entry.name), entry.name)
  const versions: SkillVersion[] = (read.status === 'ready' && read.data?.versions) || []
  const now = versions[0]
  const shown = versions.find((v) => v.version === entry.version) ?? (entry.version === null ? now : undefined)
  const path = shown?.path ?? null
  const { read: got, again: textAgain } = useRead(async () => ({ path, text: path ? await fetchSkillText(path).catch(() => null) : '' }), path ?? '')
  /** Undefined while the text of this version is on its way, null when it could not be read. */
  const text = got.status === 'ready' && got.data.path === path ? got.data.text : undefined
  const title = skillTitle(entry.name)

  const article = useRef<HTMLElement>(null)
  const [heads, setHeads] = useState<string[]>([])
  const body = bodyOf(text ?? '')
  const find = (): HTMLElement[] => Array.from(article.current?.querySelectorAll<HTMLElement>('.md-doc h1, .md-doc h2, .md-doc h3, .md-doc h4, .md-doc h5, .md-doc h6') ?? [])
  useEffect(() => setHeads(find().map((h) => (h.textContent ?? '').trim())), [body])
  const go = (i: number): void => {
    const h = find()[i]
    if (!h) return
    h.tabIndex = -1
    h.scrollIntoView?.({ block: 'start' })
    h.focus({ preventScroll: true })
  }
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text ?? '')
      say('Copied.')
    } catch {
      say('It could not be copied.')
    }
  }

  const inside = (): ReactElement => {
    if (read.status === 'loading' || text === undefined) return <Waiting label="Loading the skill" />
    if (read.status === 'failed') return <Failed title="This skill could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={again} />
    if (text === null) return <Failed title="The text could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={textAgain} />
    if (!path) return <Nothing title={read.data ? 'This version has no text any more' : 'The Library does not list it'} text={read.data ? 'Choose another version at the top.' : 'A skill is listed only when a run made it.'} />
    return (
      <div className="lb-read md-note">
        <article className="k-pr" ref={article}>
          <h1>{title}</h1>
          <Markdown className="md-doc" text={body} />
        </article>
        <aside className="k-col">
          {heads.length > 1 && (
            <Part title="On this page">
              <nav className="k-col lb-lines" aria-label="On this page">
                {heads.map((h, i) => (
                  <button key={i} type="button" className="k-lk k-t14 k-f2" onClick={() => go(i)}>
                    {h}
                  </button>
                ))}
              </nav>
            </Part>
          )}
          <Part title="Changes">
            <ul className="k-col lb-lines k-t13 k-m">
              {versions.map((v) => (
                <li key={v.version}>
                  Version {v.version}
                  {v.at && `, ${when(v.at)}`}: {sourceWords(v.from, read.status === 'ready' ? (read.data?.skill.trial ?? null) : null)}.
                </li>
              ))}
            </ul>
          </Part>
        </aside>
      </div>
    )
  }
  return (
    <Page
      label={title}
      crumbs={[
        { label: 'Library', to: libraryRoute() },
        { label: 'Skills', to: libraryRoute({ tab: 'skills', entry: libraryEntry(entry.name) }) },
      ]}
      title={title}
      actions={
        <>
          {shown && <Select small width={140} label="Version" value={String(shown.version)} onChange={(v) => navigate(readRoute(entry.name, v === String(now.version) ? null : Number(v)), { replace: true })} options={versions.map((v) => ({ value: String(v.version), label: `Version ${v.version}${v === now ? ', now' : ''}` }))} />}
          <IconButton icon="copy" label="Copy the text" disabled={!body} onClick={() => void copy()} />
        </>
      }
    >
      {inside()}
      {said}
    </Page>
  )
}
