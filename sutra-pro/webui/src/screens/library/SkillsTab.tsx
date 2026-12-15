import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CopyButton } from '../../components/ui/CopyButton'
import { Disclosure } from '../../components/ui/Disclosure'
import { Pagination } from '../../components/ui/Pagination'
import type { LibrarySkill, LibrarySkillRule, SkillTrial } from '../../api/libraryItems'
import { EntryNote, LibraryHow, LibrarySearch, Maker, useCommitSearch, useEntryFocus } from './LibraryBits'
import { ReuseNote } from './ReuseNote'
import { addressOf, entryOf, isEntry, libraryParams, queryOf } from './libraryParams'
import { useLibraryPager } from './useLibraryPager'

export const SKILL_SIZES = [12, 24, 48] as const

/** How a skill gets here, in the order a run follows. */
export const SKILL_STEPS = [
  { tone: 'reuse', name: 'Reuse', text: 'A part needs know-how. If a skill in the library fits, the planner gives it to the part’s builder.' },
  { tone: 'extend', name: 'Find', text: 'None fits? The planner looks in the sources you listed and takes a skill as text only.' },
  { tone: 'create', name: 'Write', text: 'Still none? It writes one for the need. A text close to an existing skill becomes that skill’s next version.' },
] as const
const DEFAULT_SIZE = 12
/** Rules a skill card shows; the rest open in a Disclosure under it. */
export const RULES_SHOWN = 4

function RuleRows({ rules }: { rules: readonly LibrarySkillRule[] }): ReactElement {
  return (
    <>
      {rules.map((r, i) => (
        <div className="rule" key={`${r.tag}:${i}`}>
          <span className={`rule-tag ${r.tag}`}>{r.tag}</span>
          <span className="rule-text">{r.fn ? `${r.fn}: ${r.text}` : r.text}</span>
        </div>
      ))}
    </>
  )
}

/** The pill's words: the function the skill serves ("payments"); two or more are named up to two, then "+N". The full list is its title. */
export function functionPill(fns: readonly string[]): string {
  if (fns.length === 0) return 'Skill'
  return fns.length <= 2 ? fns.join(', ') : `${fns.slice(0, 2).join(', ')} +${fns.length - 2}`
}

/** A workflow skill's record in plain words: how many builds were given it, and how many of those passed their checks. */
export function recordLine(t: SkillTrial): string {
  if (t.used === 0) return 'Not used in a build yet'
  const all =
    t.used === 1
      ? `1 build used it. It ${t.passed === 1 ? 'passed' : 'failed'} its checks.`
      : `${t.used} builds used it. ${t.passed === 0 ? 'None' : t.passed === t.used ? 'All' : String(t.passed)} passed their checks.`
  if (t.versionUsed === t.used) return all
  // the trial spans versions: the version shown comes first, the trial's totals after
  const mine = t.versionUsed === 0 ? 'This version: not used in a build yet.' : `This version: ${t.versionUsed} build${t.versionUsed === 1 ? '' : 's'}, ${t.versionPassed} passed.`
  return `${mine} Across its trial: ${all.charAt(0).toLowerCase()}${all.slice(1)}`
}

/** The Vault path of a workflow skill's text: the newest version, or an earlier one by its number. */
export function skillNote(id: string, name: string, version?: number | null): string {
  return version ? `library/workflow-skills/${name}/v${version}.md` : id
}

/** Where a skill's text came from, with the source's own name when it was taken from one. */
export function sourceLine(t: SkillTrial): string | null {
  if (!t.from) return null
  if (t.from === 'internet' && t.fromSource) return `${FROM_WORDS.internet}: ${t.fromSource}`
  if (t.from === 'written' && t.need) return `Written by a run’s planner for this need: ${t.need}`
  return FROM_WORDS[t.from]
}

/** The command that starts a skill's promotion test, when the server did not send the one for this computer: the data folder is left to fill in. */
export function testCommand(name: string): string {
  return `python -m sutra_app.engine.wf_skills_promote ${name} --data-dir <the app's data folder>`
}

/** The pill of each standing: its word, its colour and what it means. */
const STANDING: Record<SkillTrial['status'], { word: string; pill: string; title: string }> = {
  provisional: { word: 'On trial', pill: 'pill-amber', title: 'It is used, and is on trial until a test proves it.' },
  proven: { word: 'Proven', pill: 'pill-passed', title: 'It won a test against building without it.' },
  dropped: { word: 'Dropped', pill: 'pill-neutral', title: 'No builder gets it any more.' },
}

const FROM_WORDS: Record<NonNullable<SkillTrial['from']>, string> = {
  written: 'Written by a run’s planner for a need',
  internet: 'Taken from a listed source',
  rewrite: 'Corrected from a builder’s notes',
}

/** A workflow skill (D679): where it stands, when to use it, and what its uses showed. It has no rules to list. */
function TrialCard({ s, t, selected, used }: { s: LibrarySkill; t: SkillTrial; selected: boolean; used: number | null }): ReactElement {
  const ref = useEntryFocus(selected, 'nearest')      // the least scroll, so the line that says why this card is shown, and "All skills", stay in view
  const shown = Number((s.version ?? '').replace(/^v/, '')) || null
  const earlier = used !== null && shown !== null && used < shown ? used : null
  const proven = t.status === 'proven'
  const stand = STANDING[t.status]
  return (
    <article className="card" ref={ref} tabIndex={selected ? -1 : undefined} aria-current={selected ? 'true' : undefined}>
      <div className="crow">
        <span className={`pill ${stand.pill}`} title={stand.title}>
          {stand.word}
        </span>
        {s.version && <span className="ver">{s.version}</span>}
      </div>
      {earlier !== null && (
        <div className="skill-used" role="note">
          <p className="skill-used-head">Used in this part: version {earlier}</p>
          <Link className="btn" to={`/vault?note=${encodeURIComponent(skillNote(s.id, s.name, earlier))}`}>
            Read version {earlier}, as its builder read it
          </Link>
          <p className="skill-used-rest">The rest of this card is the newest, version {shown}.</p>
        </div>
      )}
      <Link className="cname tight clamp-2 skill-open" title={`Read ${s.name}: the text a builder gets`} to={`/vault?note=${encodeURIComponent(s.id)}`}>
        {s.name}
      </Link>
      {t.description && (
        <p className="cmeta" title={t.description}>
          {t.description}
        </p>
      )}
      <div className="rules">
        <div className="rule">
          <span className={`rule-tag ${t.passed > 0 ? 'always' : 'ask'}`}>builds</span>
          <span className="rule-text">{recordLine(t)}</span>
        </div>
        {proven && (
          <div className="rule">
            <span className="rule-tag always">test</span>
            <span className="rule-text">It did better than a build without it</span>
          </div>
        )}
        {sourceLine(t) && (
          <div className="rule">
            <span className="rule-tag ask">source</span>
            <span className="rule-text">{sourceLine(t)}</span>
          </div>
        )}
        {t.status === 'dropped' && (
          <div className="rule">
            <span className="rule-tag never">dropped</span>
            <span className="rule-text">{t.why ? `No builder gets it any more: ${t.why}.` : 'No builder gets it any more.'}</span>
          </div>
        )}
        <div className="rule-more">
          <Link className="skill-read" to={`/vault?note=${encodeURIComponent(s.id)}`}>
            Read the skill
          </Link>
        </div>
        {t.status === 'provisional' && !t.ready && (
          <div className="rule-more">On trial until it does better than a build without it. {t.waiting ?? ''}</div>
        )}
        {t.status === 'provisional' && t.ready && (
          <Disclosure level="row" title="Start its test">
            <SkillTest name={s.name} version={shown} t={t} />
          </Disclosure>
        )}
      </div>
      <div className="foot-row card-foot wraps">
        <Maker by={s.madeBy} workflow />
      </div>
    </article>
  )
}

/** What opens under "Start its test": the copy button first (brought into view as it opens), then which version is tested on which build. */
function SkillTest({ name, version, t }: { name: string; version: number | null; t: SkillTrial }): ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.firstElementChild?.scrollIntoView?.({ block: 'nearest' })      // the copy button, whole, with room below it (scroll-margin)
  }, [])
  const command = t.testCommand ?? testCommand(name)
  const shell = t.testShell ?? 'a terminal'
  return (
    <div className="skill-test" ref={ref}>
      <CopyButton label="command" value={command} text="Copy the command" />
      <p>
        {`It tests version ${version ?? '?'}: one build with it, one without, on the folder of an earlier build`}
        {t.replayWorkflow ? ` of the workflow “${t.replayWorkflow}”` : ''}
        {t.replayVersion !== null && t.replayVersion !== version ? ` that used version ${t.replayVersion}` : ''}
        {'. It stays only if it does better. The test spends model calls, so you start it: '}
        {shell === 'PowerShell' ? 'open PowerShell and run the command.' : `run the command in ${shell}.`}
        {' If the skill or that build changes first, the command stops before it spends anything.'}
      </p>
      <code className="skill-cmd">{command}</code>
      <p>This list updates when you come back to the window.</p>
    </div>
  )
}

function SkillCard({ s, selected, used }: { s: LibrarySkill; selected: boolean; used: number | null }): ReactElement {
  if (s.trial) return <TrialCard s={s} t={s.trial} selected={selected} used={used} />
  return <RulesCard s={s} selected={selected} />
}

function RulesCard({ s, selected }: { s: LibrarySkill; selected: boolean }): ReactElement {
  const ref = useEntryFocus(selected)
  const shown = s.rules.slice(0, RULES_SHOWN)
  const rest = s.rules.slice(RULES_SHOWN)
  const more = Math.max(s.ruleCount - shown.length, 0)
  const unlisted = Math.max(s.ruleCount - s.rules.length, 0)
  return (
    <article className="card" ref={ref} tabIndex={selected ? -1 : undefined} aria-current={selected ? 'true' : undefined}>
      <div className="crow">
        <span className="pill pill-blue" title={s.functions.join(', ') || undefined}>
          {functionPill(s.functions)}
        </span>
        {s.version && <span className="ver">{s.version}</span>}
      </div>
      <div className="cname clamp-2" title={s.name}>
        {s.name}
      </div>
      <div className="rules">
        {shown.length === 0 && <div className="cmeta">No rules are listed on this skill.</div>}
        <RuleRows rules={shown} />
        {more > 0 && (
          <Disclosure level="row" title={`+${more} more rule${more === 1 ? '' : 's'}`}>
            <div className="rules">
              <RuleRows rules={rest} />
              {unlisted > 0 && <div className="rule-more">{unlisted} more not listed here.</div>}
            </div>
          </Disclosure>
        )}
      </div>
      <div className="foot-row card-foot">
        <Maker by={s.madeBy} />
        <ReuseNote item={s} counted={false} />
      </div>
    </article>
  )
}

/** The Skills tab: a skill is listed only when the server proved a run made it (`GET /api/vault/library?kind=skill`). With workflow skills
 *  on (D679) a run writes or takes the skills its builders read, and each is shown with where it stands (on trial, proven) and its
 *  record; with none made the tab says so. The packaged practice packs are not skills: they are picked for a team under Rules. */
export function SkillsTab(): ReactElement {
  const [params, setParams] = useSearchParams()
  // a link to a skill (`?entry=<name>`) lists the skills of that name, with the entry selected; a search of the person's own replaces it
  const entry = entryOf(params)
  const q = queryOf(params) || entry?.name || ''

  const onSearch = useCommitSearch()
  const toRules = (): void => setParams(libraryParams({ tab: 'rules', team: addressOf(params).team }))
  const toAll = (): void => setParams(libraryParams({ tab: 'skills', team: addressOf(params).team }))

  const { list, items } = useLibraryPager('skill', { origins: [], q, defaultSize: DEFAULT_SIZE, sizes: SKILL_SIZES })
  const heading = useRef<HTMLHeadingElement>(null)
  const page = items.page
  // a test runs in a terminal, outside this window: the standing is read again when the person comes back
  const reload = items.reload
  useEffect(() => {
    const again = (): void => reload()
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [reload])
  // a workflow skill opened from a part's Runs on is the card of that name, whatever version the card shows now
  const selectedHere = (s: LibrarySkill): boolean => isEntry(s, entry) || (s.trial !== null && entry !== null && s.name === entry.name)
  const usedHere = (s: LibrarySkill): number | null => (s.trial !== null && entry !== null && s.name === entry.name ? entry.version : null)

  return (
    <div className="lib-tab">
      <LibrarySearch label="skills" value={q} onCommit={onSearch} />

      <div className="lib-scroll">
        <LibraryHow steps={SKILL_STEPS} tag="A new skill is on trial until it does better than a build without it. You start that test, because it spends model calls.">
          A skill is what a builder reads before it works. A part’s “Runs on” row names the skills its builder read.
        </LibraryHow>

        {entry && (
          <p className="skill-arrived" role="note">
            Showing the skill {entry.name}, as a part’s “Runs on” row named it.{' '}
            <button type="button" className="linkbtn" onClick={toAll}>
              All skills
            </button>
          </p>
        )}

        <div className="grouphd">
          <h2 className="bric" tabIndex={-1} ref={heading}>
            Skills
          </h2>
          <span className="desc">what a builder reads before it works, on trial until a test proves it</span>
        </div>

        {items.status === 'loading' && (
          <div className="lib-state" role="status">
            Loading skills…
          </div>
        )}
        {items.status === 'error' && (
          <div className="lib-state" role="alert">
            <p>The library could not load right now.</p>
            <button type="button" className="btn" onClick={items.reload}>
              Try again
            </button>
          </div>
        )}
        {items.status === 'ready' && page && page.total === 0 && (
          <div className="lib-state">
            {q ? (
              `No skills match “${q}”. Try a shorter word, or clear the search.`
            ) : (
              <>
                <p className="lib-empty-head">No skills yet.</p>
                <p>A skill appears here when a run writes one for its builders, or takes one from a source you listed.</p>
                <p className="lib-empty-head">Turn on Workflow skills in the engine settings, for every team or for one, to let its runs do that.</p>
                <p>When it is on, the next run whose parts need know-how makes the first skills here.</p>
                <Link className="btn" to="/settings?group=engine">
                  Open the engine settings
                </Link>
                <button type="button" className="btn ghost" onClick={toRules}>
                  Practice packs you can pick for a team are under Rules
                </button>
              </>
            )}
          </div>
        )}
        {items.status === 'ready' && page && page.items.length > 0 && (
          <div className="grid grid-skl">
            {page.items.map((s) => (
              <SkillCard key={s.id} s={s} selected={selectedHere(s)} used={usedHere(s)} />
            ))}
          </div>
        )}
        {entry && items.status === 'ready' && page && !page.items.some((s) => selectedHere(s)) && (
          <EntryNote entry={entry} what="skill" whole={page.total === page.items.length} />
        )}
      </div>

      <div className="lib-pager">
        <Pagination list={list} label="Skills" headingRef={heading} busy={items.busy && items.status === 'ready'} />
      </div>
    </div>
  )
}
