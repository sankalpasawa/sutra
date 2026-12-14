import { useRef } from 'react'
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
  if (t.used === 1) return `1 build used it. It ${t.passed === 1 ? 'passed' : 'failed'} its checks.`
  const share = t.passed === 0 ? 'None' : t.passed === t.used ? 'All' : String(t.passed)
  return `${t.used} builds used it. ${share} passed their checks.`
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

/** A workflow skill (D638): where it stands, when to use it, and what its uses showed. It has no rules to list. */
function TrialCard({ s, t, selected }: { s: LibrarySkill; t: SkillTrial; selected: boolean }): ReactElement {
  const ref = useEntryFocus(selected)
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
      <Link className="cname tight clamp-2 skill-open" title={`Read ${s.name}: the text a builder gets`} to={`/vault?note=${encodeURIComponent(s.id)}`}>
        {s.name}
      </Link>
      {t.description && (
        <p className="cmeta clamp-3" title={t.description}>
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
        {t.status === 'provisional' && !t.ready && <div className="rule-more">On trial until it does better than a build without it.</div>}
        {t.status === 'provisional' && t.ready && (
          <Disclosure level="row" title="Ready for its test: how to start it">
            <div className="skill-test">
              <p>One build with it, one without. It stays only if it does better. The test spends model calls, so you start it, from a terminal:</p>
              <code className="skill-cmd">{t.testCommand ?? testCommand(s.name)}</code>
              <CopyButton label="command" value={t.testCommand ?? testCommand(s.name)} text="Copy the command" />
            </div>
          </Disclosure>
        )}
      </div>
      <div className="foot-row card-foot wraps">
        <Maker by={s.madeBy} workflow />
        <ReuseNote item={s} counted={false} />
      </div>
    </article>
  )
}

function SkillCard({ s, selected }: { s: LibrarySkill; selected: boolean }): ReactElement {
  if (s.trial) return <TrialCard s={s} t={s.trial} selected={selected} />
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
 *  on (D638) a run writes or takes the skills its builders read, and each is shown with where it stands (on trial, proven) and its
 *  record; with none made the tab says so. The packaged practice packs are not skills: they are picked for a team under Rules. */
export function SkillsTab(): ReactElement {
  const [params, setParams] = useSearchParams()
  // a link to a skill (`?entry=<name>`) lists the skills of that name, with the entry selected; a search of the person's own replaces it
  const entry = entryOf(params)
  const q = queryOf(params) || entry?.name || ''

  const onSearch = useCommitSearch()
  const toRules = (): void => setParams(libraryParams({ tab: 'rules', team: addressOf(params).team }))

  const { list, items } = useLibraryPager('skill', { origins: [], q, defaultSize: DEFAULT_SIZE, sizes: SKILL_SIZES })
  const heading = useRef<HTMLHeadingElement>(null)
  const page = items.page

  return (
    <div className="lib-tab">
      <LibrarySearch label="skills" value={q} onCommit={onSearch} />

      <div className="lib-scroll">
        <LibraryHow lead>
          A skill is what a builder reads before it works. When a part of a run needs know-how, the run’s planner picks a skill that fits, takes one from a
          source you listed, or writes one, and the part’s “Runs on” row names it. Each skill is on trial until it does better than a build without it. You
          start that test, because it spends model calls.
        </LibraryHow>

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
                <p className="lib-empty-head">Turn on Workflow skills in a team’s settings to let its runs do that.</p>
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
              <SkillCard key={s.id} s={s} selected={isEntry(s, entry)} />
            ))}
          </div>
        )}
        {entry && items.status === 'ready' && page && !page.items.some((s) => isEntry(s, entry)) && (
          <EntryNote entry={entry} what="skill" whole={page.total === page.items.length} />
        )}
      </div>

      <div className="lib-pager">
        <Pagination list={list} label="Skills" headingRef={heading} busy={items.busy && items.status === 'ready'} />
      </div>
    </div>
  )
}
