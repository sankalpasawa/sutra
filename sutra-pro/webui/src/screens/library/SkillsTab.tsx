import { useRef } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Disclosure } from '../../components/ui/Disclosure'
import { Pagination } from '../../components/ui/Pagination'
import type { LibrarySkill, LibrarySkillRule } from '../../api/libraryItems'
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

function SkillCard({ s, selected }: { s: LibrarySkill; selected: boolean }): ReactElement {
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

/** The Skills tab: a skill is listed only when the server proved an agent wrote it (`GET /api/vault/library?kind=skill`). Today the
 *  server lists none, and the tab says so; nothing is shown that an agent did not make. The packaged practice packs are not skills:
 *  they are picked for a team under Rules. */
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
        <LibraryHow>A skill is listed only when an agent wrote it; nothing is shown that an agent did not make.</LibraryHow>

        <div className="grouphd">
          <h2 className="bric" tabIndex={-1} ref={heading}>
            Skills
          </h2>
          <span className="desc">the rules a function follows: always, ask, never</span>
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
                <p>A skill appears here when an agent writes one. Nothing is shown that an agent did not make.</p>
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
