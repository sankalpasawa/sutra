import { useState } from 'react'
import type { ReactElement } from 'react'
import { ApiError } from '../../api/client'
import { fetchSkills } from '../../api/libraryItems'
import type { LibrarySkill, SkillTrial } from '../../api/libraryItems'
import { fetchSkillDetail } from '../../api/skillDetail'
import type { SkillDetail, SkillMaker } from '../../api/skillDetail'
import { Button, LinkButton } from '../../components/ui/Button'
import { CopyButton } from '../../components/ui/CopyButton'
import { Mark } from '../../components/ui/Mark'
import { SidePanel } from '../../components/ui/Page'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { Meter } from '../../components/ui/controls'
import { Wf } from '../../components/ui/lists'
import { libraryAddress, teamRoute } from '../../lib/routes'
import { day, when } from '../../lib/when'
import { useRead } from '../team/side/useRead'
import { addressOf, libraryEntry, libraryParams } from './libraryParams'
import type { LibraryEntry } from './libraryParams'
import { Part, RunLink } from './pieces'
import { STANDING, needWords, skillTitle, sourceWords, standingWords, tagOf } from './words'
import { several } from '../../lib/words'

/** Builds shown before "Show all". */
const FEW = 8
/** Where a skill's text is read. */
export const readRoute = (name: string, version?: number | null): string => libraryAddress(libraryParams({ ...addressOf(new URLSearchParams({ tab: 'skills' })), entry: libraryEntry(name, version), read: true }))
const runRoute = (u: SkillMaker): string | null => (u.team ? teamRoute(u.team, { run: u.run, tab: 'map', side: u.workflow ? 'workflow' : undefined, of: u.workflow ?? undefined }) : null)
/** The command that starts a skill's test, when the server did not send the one for this computer. */
export const testCommand = (name: string): string => `python -m sutra_app.engine.wf_skills_promote ${name} --data-dir <the app's data folder>`

/** The skill's record of builds; null for a skill of rules, or one the Library no longer lists. */
export const readSkill = (name: string): Promise<SkillDetail | null> =>
  fetchSkillDetail(name).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  })

/** One skill, beside the list: where it stands, how the builds that read it went, how it is tested, where it came from and who used it. */
export function SkillPanel({ entry, listed, onClose }: { entry: LibraryEntry; listed: LibrarySkill | null; onClose: () => void }): ReactElement {
  const { read, again } = useRead(async (): Promise<SkillDetail | LibrarySkill | null> => {
    const ofRules = (s: LibrarySkill | null | undefined): LibrarySkill | null => (s && s.trial === null ? s : null)
    // a skill of rules has no record of its own: what the list says about it is all there is, also when it stands on another page of the list
    return ofRules(listed) ?? (await readSkill(entry.name)) ?? ofRules((await fetchSkills({ q: entry.name, offset: 0, limit: 10 })).items.find((s) => s.name === entry.name))
  }, `${entry.name}|${listed?.trial?.used ?? ''}|${listed?.trial?.status ?? ''}`)
  const found = read.status === 'ready' ? read.data : null
  const skill = found ? ('skill' in found ? found.skill : found) : listed
  const frame = (body: ReactElement): ReactElement => (
    <SidePanel label="Skill" title={skillTitle(entry.name)} sign={skill && <Mark state={skill.trial ? STANDING[skill.trial.status].mark : 'off'} size={18} />} onClose={onClose}>
      {body}
    </SidePanel>
  )
  if (read.status === 'loading') return frame(<Waiting label="Loading the skill" />)
  if (read.status === 'failed') return frame(<Failed left title="This skill could not be read" error={read.error} onRetry={again} />)
  if (found && !('skill' in found)) return frame(<Rules s={found} />)
  if (!found?.skill.trial) return frame(<Nothing left title="The Library does not list it" text="A skill is listed only when a run made it." />)
  return frame(<Body d={found} t={found.skill.trial} asked={entry.version} />)
}

/** A skill of rules: it is a list of what to do, ask or never do. */
const Rules = ({ s }: { s: LibrarySkill }): ReactElement => (
  <>
    <p className="k-t14 k-f2">{s.functions.length > 0 ? `Rules for ${s.functions.join(', ')}.` : 'A skill of rules.'}</p>
    <Part title="Its rules" end={s.ruleCount}>
      <ul className="lb-list k-t14">
        {s.rules.map((r, i) => (
          <li key={i}>
            <Mark state={r.tag === 'always' ? 'done' : r.tag === 'ask' ? 'ask' : 'bad'} size={15} label={r.tag} />
            <span className="k-gr k-f2 k-wrap">{r.text}</span>
          </li>
        ))}
      </ul>
      {s.ruleCount > s.rules.length && <p className="k-t13 k-m">{s.ruleCount - s.rules.length} more are not listed here.</p>}
    </Part>
  </>
)

function Body({ d, t, asked }: { d: SkillDetail; t: SkillTrial; asked: number | null }): ReactElement {
  const { skill } = d
  const now = d.versions[0]
  const [all, setAll] = useState(false)
  const older = asked !== null && now && asked < now.version ? asked : null
  return (
    <>
      <div className="k-col lb-lead">
        {t.description && <p className="k-t14 k-wrap">{t.description}</p>}
        <p className="k-t14 k-f2 k-wrap">{standingWords(t)}</p>
        <div className="k-row lb-acts">
          <LinkButton look="primary" icon="file" to={readRoute(skill.name)}>
            Read it
          </LinkButton>
          {older !== null && <LinkButton to={readRoute(skill.name, older)}>Read version {older}</LinkButton>}
        </div>
        {older !== null && <p className="k-t13 k-m">You came from a builder that read version {older}. Version {now.version} is the one of now.</p>}
      </div>

      {t.used > 0 && (
        <Part title="Checks passed">
          <div className="lb-bars k-t13">
            <span className="k-m">In its trial</span>
            <Meter value={t.passed} total={t.used} tone={t.passed === t.used ? 'ok' : undefined} label={`${t.passed} of ${t.used} builds passed`} />
            <span className="k-num">
              {t.passed} of {t.used}
            </span>
            {t.versionUsed !== t.used && t.versionUsed > 0 && (
              <>
                <span className="k-m">This version</span>
                <Meter value={t.versionPassed} total={t.versionUsed} tone={t.versionPassed === t.versionUsed ? 'ok' : undefined} label={`${t.versionPassed} of ${t.versionUsed} builds passed`} />
                <span className="k-num">
                  {t.versionPassed} of {t.versionUsed}
                </span>
              </>
            )}
          </div>
        </Part>
      )}

      {t.status === 'provisional' && t.ready && (
        <Part title="Its test">
          <p className="k-t14 k-f2 k-wrap">
            The test makes the same part twice, once with the skill and once without{t.replayWorkflow ? `: ${t.replayWorkflow}` : ''}. The skill stays only if it does better.
          </p>
          <p className="k-t13 k-m">It spends model calls, so you start it: run this command in {t.testShell ?? 'a terminal'}.</p>
          <code className="k-cb lb-command">{t.testCommand ?? testCommand(skill.name)}</code>
          <div>
            <CopyButton className="btn sm" label="command" value={t.testCommand ?? testCommand(skill.name)} text="Copy the command" />
          </div>
        </Part>
      )}

      <Part title="Where it comes from">
        <ul className="k-col lb-lines k-t14">
          {d.versions.map((v) => (
            <li key={v.version} className="k-f2 k-wrap">
              {d.versions.length > 1 && `Version ${v.version}: `}
              {sourceWords(v.from, t)}
              {v.at && `, ${when(v.at)}`}
              {v.madeBy && (
                <>
                  , in{' '}
                  <RunLink to={runRoute(v.madeBy)}>
                    <Wf tag={v.madeBy.workflowName ? tagOf(v.madeBy.workflow) : undefined} name={v.madeBy.workflowName ?? tagOf(v.madeBy.workflow) ?? 'a run'} />
                  </RunLink>
                </>
              )}
              . {needWords(v.from, t)}
            </li>
          ))}
        </ul>
      </Part>

      {d.uses.length > 0 && (
        <Part title="Used by" end={d.useTotal > FEW ? d.useTotal : undefined}>
          <ul className="lb-list lb-uses k-t14">
            {(all ? d.uses : d.uses.slice(0, FEW)).map((u, i) => (
              <li key={i} title={[u.attempts ? several(u.attempts, 'try', 'tries') : '', ...u.notes].filter(Boolean).join('. ') || undefined}>
                <Mark size={15} state={u.passed ? 'done' : 'bad'} label={u.passed ? 'passed' : 'did not pass'} />
                <RunLink to={runRoute(u)}>
                  <Wf tag={u.workflowName ? tagOf(u.workflow) : undefined} name={u.workflowName ?? tagOf(u.workflow) ?? 'a run'} />
                </RunLink>
                <span className="k-t12 k-m">{day(u.at)}</span>
              </li>
            ))}
          </ul>
          {d.uses.length > FEW && !all && (
            <div>
              <Button look="ghost" small onClick={() => setAll(true)}>
                Show {d.useTotal > d.uses.length ? `the newest ${d.uses.length}` : `all ${d.uses.length}`}
              </Button>
            </div>
          )}
        </Part>
      )}
    </>
  )
}
