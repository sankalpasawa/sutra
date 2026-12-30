import { useRef } from 'react'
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
import { useHeads } from '../../hooks/useHeads'
import { useRead } from '../../hooks/useRead'
import { readRoute, readSkill } from './SkillPanel'
import { libraryEntry } from './libraryParams'
import type { LibraryEntry } from './libraryParams'
import { Part } from './pieces'
import { needWords, skillTitle, sourceWords } from './words'

/** The text without its own title, which stands over it already. */
const bodyOf = (text: string): string => text.replace(/^\s*#\s+[^\n]*\n/, '')

/** A skill, whole, as a builder reads it: its text, what is on the page, and where each version came from. */
export function ReadSkill({ entry }: { entry: LibraryEntry }): ReactElement {
  const navigate = useNavigate()
  const { said, say } = useSaid()
  const { read, again } = useRead(() => readSkill(entry.name), entry.name)
  const versions: SkillVersion[] = (read.status === 'ready' && read.data?.versions) || [], trial = (read.status === 'ready' && read.data?.skill.trial) || null
  const now = versions[0]
  const shown = versions.find((v) => v.version === entry.version) ?? (entry.version === null ? now : undefined)
  const path = shown?.path ?? null
  const { read: got, again: textAgain } = useRead(async () => (path ? await fetchSkillText(path) : ''), path ?? '', path ?? '')
  const text = got.status === 'ready' ? got.data : ''
  const title = skillTitle(entry.name)

  const article = useRef<HTMLElement>(null)
  const body = bodyOf(text ?? '')
  const { list: heads, go } = useHeads(article, body)
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text ?? '')
      say('Copied.')
    } catch {
      say('It could not be copied.')
    }
  }

  const inside = (): ReactElement => {
    if (read.status === 'loading' || got.status === 'loading') return <Waiting label="Loading the skill" />
    if (read.status === 'failed') return <Failed title="This skill could not be read" error={read.error} onRetry={again} />
    if (got.status === 'failed') return <Failed title="The text could not be read" error={got.error} onRetry={textAgain} />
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
                    {h.text}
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
                  {v.at && `, ${when(v.at)}`}: {sourceWords(v.from, trial)}. {needWords(v.from, trial)}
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
