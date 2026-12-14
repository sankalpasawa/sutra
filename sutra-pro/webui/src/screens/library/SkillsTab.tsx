import { useRef } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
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

/** A workflow skill's record in plain words: "Used 3 times, passed 2", or that no build has used it yet. */
export function recordLine(t: SkillTrial): string {
  if (t.used === 0) return 'Not used by a build yet'
  return `Used ${t.used} time${t.used === 1 ? '' : 's'}, passed ${t.passed}`
}

/** The pill of each standing: its word, its colour and what it means. */
const STANDING: Record<SkillTrial['status'], { word: string; pill: string; title: string }> = {
  provisional: { word: 'On trial', pill: 'pill-amber', title: 'It is used, and is on trial until a test proves it.' },
  proven: { word: 'Proven', pill: 'pill-passed', title: 'It won a test against building without it.' },
  dropped: { word: 'Dropped', pill: 'pill-neutral', title: 'No builder is given it any more.' },
}

const FROM_WORDS: Record<NonNullable<SkillTrial['from']>, string> = {
  written: 'Written for a need',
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
      <div className="cname tight clamp-2" title={s.name}>
        {s.name}
      </div>
      {t.description && (
        <p className="cmeta clamp-3" title={t.description}>
          {t.description}
        </p>
      )}
      <div className="rules">
        <div className="rule">
          <span className={`rule-tag ${t.passed > 0 ? 'always' : 'ask'}`}>record</span>
          <span className="rule-text">{recordLine(t)}</span>
        </div>
        {t.from && (
          <div className="rule">
            <span className="rule-tag ask">source</span>
            <span className="rule-text">{FROM_WORDS[t.from]}</span>
          </div>
        )}
        {t.status === 'dropped' && (
          <div className="rule">
            <span className="rule-tag never">dropped</span>
            <span className="rule-text">{t.why ? `Because ${t.why}.` : 'No builder is given it any more.'}</span>
          </div>
        )}
        {t.ready && !proven && <div className="rule-more">Ready to test: it has been used enough to try it against building without it.</div>}
      </div>
      <div className="foot-row card-foot">
        <Maker by={s.madeBy} />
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
        <LibraryHow>A skill is listed only when a run wrote it or took it from a source you listed; nothing else is shown.</LibraryHow>

        <div className="grouphd">
          <h2 className="bric" tabIndex={-1} ref={heading}>
            Skills
          </h2>
          <span className="desc">what a builder reads before it works; each is on trial until a test proves it</span>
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
                <p>Turn on Workflow skills in a team’s settings to let its runs do that.</p>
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
