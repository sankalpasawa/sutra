import { useEffect } from 'react'
import type { ReactElement } from 'react'
import type { LibrarySkill, SkillStatus } from '../../api/libraryItems'
import { Button, LinkButton } from '../../components/ui/Button'
import { Mark } from '../../components/ui/Mark'
import { Row, Table } from '../../components/ui/lists'
import { Pager } from '../../components/ui/Pager'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { Seg } from '../../components/ui/controls'
import { LibraryPage, useShelves } from './LibraryPage'
import { SkillPanel } from './SkillPanel'
import { libraryEntry } from './libraryParams'
import type { LibraryEntry } from './libraryParams'
import { Find, Line, Passed, useLibraryAddress } from './pieces'
import { useLibraryPager } from './useLibraryPager'
import { SOURCE, STANDING, skillTitle } from './words'
import { several } from '../../lib/words'

const COLS = [
  { name: 'Skill', width: 'minmax(160px, 322px)' },
  { name: 'What it teaches', width: 'minmax(0, 1fr)' },
  { name: 'State', width: '92px' },
  { name: 'Checks passed', width: '150px' },
  { name: 'Comes from', width: '140px' },
]
const BESIDE = COLS.slice(0, 3)

/** What a skill teaches, in one line. A skill of rules has no such line of its own: its first rule stands for it. */
const teaches = (s: LibrarySkill): string => s.trial?.description || s.rules[0]?.text || s.functions.join(', ')

/** The shelf of skills: what each teaches, where it stands, and how the builds that read it went. One opens beside the list. */
export function SkillsShelf({ entry }: { entry: LibraryEntry | null }): ReactElement {
  const { address, to, open } = useLibraryAddress()
  const { counts, count } = useShelves()
  const standing = address.standing ?? ''
  const q = address.q ?? ''
  const { list, items } = useLibraryPager('skill', { standing, q })
  const page = items.page
  const c = page?.counts
  const all = c?.agent ?? counts.skills
  useEffect(() => {
    if (c) count('skills', c.agent)
  }, [c, count])
  // a skill's test runs in a terminal, outside this window: the list is read again when you come back
  const reload = items.reload
  useEffect(() => {
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])

  const isOn = (s: LibrarySkill): boolean => entry !== null && s.name === entry.name
  const seg = (value: SkillStatus | '', label: string, n: number | undefined): { value: SkillStatus | ''; label: string } => ({ value, label: n === undefined ? label : `${label} ${n}` })
  return (
    <LibraryPage
      tab="skills"
      h1={all === undefined ? 'What the builders know.' : all === 0 ? 'The builders have no skills yet.' : `The builders have ${several(all, 'skill')}.`}
      sub="A builder reads a skill before it works. A skill stays on trial until builds with it do better than builds without."
      onClose={() => open({ entry: undefined })}
      right={entry && <SkillPanel key={entry.name} entry={entry} listed={page?.items.find(isOn) ?? null} onClose={() => open({ entry: undefined })} />}
      tools={
        <>
          <Seg small label="Which skills" value={standing} onChange={(v) => to({ standing: v, entry: undefined })} options={[seg('', 'All', all), seg('proven', 'Proven', c?.standing.proven), seg('provisional', 'On trial', c?.standing.provisional), seg('dropped', 'Dropped', c?.standing.dropped)]} />
          <span className="k-gr" />
          <Find label="Find a skill" value={q} width={entry ? 180 : 260} onCommit={(text) => to({ q: text, entry: undefined }, true)} />
        </>
      }
    >
      {items.status === 'loading' && <Waiting rows={8} label="Loading the skills" />}
      {items.status === 'error' && <Failed title="The skills could not be read" error={items.error} onRetry={items.reload} />}
      {page &&
        (page.items.length > 0 ? (
          <div className={`lb-rows${entry ? '' : ' lb-skills'}`} aria-busy={items.busy || undefined}>
            <Table label="Skills" cols={entry ? BESIDE : COLS}>
              {page.items.map((s) => (
                <Row
                  key={s.id}
                  on={isOn(s)}
                  onOpen={() => open({ entry: isOn(s) ? undefined : libraryEntry(s.name) })}
                  cells={[
                    <span key="n" className="k-row lb-name">
                      <Mark state={s.trial ? STANDING[s.trial.status].mark : 'off'} size={15} />
                      <Line>{skillTitle(s.name)}</Line>
                    </span>,
                    <Line key="t" soft>
                      {teaches(s)}
                    </Line>,
                    <span key="s" className="k-t13 k-m">
                      {s.trial ? STANDING[s.trial.status].word : 'rules'}
                    </span>,
                    ...(entry
                      ? []
                      : [
                          <Passed key="p" passed={s.trial?.passed ?? 0} of={s.trial?.used ?? 0} none={s.trial ? 'not used yet' : 'not counted'} />,
                          <span key="f" className="k-t13 k-m">
                            {s.trial?.from ? SOURCE[s.trial.from] : 'a run'}
                          </span>,
                        ]),
                  ]}
                />
              ))}
            </Table>
          </div>
        ) : q || standing ? (
          <Nothing title={q ? `No skill matches “${q}”` : 'No skill stands here'} text={q ? 'Try a shorter word.' : undefined}>
            <Button onClick={() => to({ q: undefined, standing: undefined })}>Show all</Button>
          </Nothing>
        ) : (
          <Nothing title="No skills yet" text="The next run whose work needs know-how makes the first ones: a builder’s notes, or a text from a source you listed.">
            <LinkButton to="/settings?group=engine">Settings for skills</LinkButton>
          </Nothing>
        ))}
      <div className="lb-pager">
        <Pager list={list} label="Skills" />
      </div>
    </LibraryPage>
  )
}
