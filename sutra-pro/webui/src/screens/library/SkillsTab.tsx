import { useCallback } from 'react'
import type { ReactElement } from 'react'
import { Disclosure } from '../../components/ui/Disclosure'
import { Pagination } from '../../components/ui/Pagination'
import { useSkillList } from '../../hooks/useLibraryItems'
import type { LibrarySkill, LibrarySkillRule } from '../../api/libraryItems'
import { LibrarySearch, Maker } from './LibraryBits'
import { useLibraryAddress } from './useLibraryAddress'

export const SKILL_SIZES = [12, 24, 48] as const
const DEFAULT_SIZE = 12
/** Rules a skill card shows before "+N more rules". */
export const RULES_SHOWN = 4

const TAG_WORD: Record<LibrarySkillRule['tag'], string> = { always: 'Always', ask: 'Ask', never: 'Never' }

/** The rules as a two-column grid: the tag in one fixed column, the text beside it, so no text ever wraps under a badge. */
function RuleRows({ rules }: { rules: LibrarySkillRule[] }): ReactElement {
  return (
    <>
      {rules.map((r, i) => (
        <div className="rule" key={`${r.fn}:${r.tag}:${i}`}>
          <span className={`rule-tag ${r.tag}`}>{TAG_WORD[r.tag]}</span>
          <span className="rule-text">{r.fn ? `${r.fn}: ${r.text}` : r.text}</span>
        </div>
      ))}
    </>
  )
}

function SkillCard({ s }: { s: LibrarySkill }): ReactElement {
  const shown = s.rules.slice(0, RULES_SHOWN)
  const rest = s.rules.slice(RULES_SHOWN)
  const more = Math.max(s.ruleCount - shown.length, 0)
  const unsent = s.ruleCount - s.rules.length
  const fns = s.functions.length
  return (
    <article className="lib-card">
      <div className="crow">
        <span className="pill pill-blue">{fns === 1 ? '1 function' : `${fns} functions`}</span>
      </div>
      <div className="cname clamp-2" title={s.name}>
        {s.name}
      </div>
      <div className="rules">
        <RuleRows rules={shown} />
        {more > 0 && (
          <Disclosure level="row" title={`+${more} more ${more === 1 ? 'rule' : 'rules'}`}>
            <div className="rules">
              <RuleRows rules={rest} />
              {unsent > 0 && <p className="rule-more">The skill holds {s.ruleCount} rules; the first {s.rules.length} are listed here.</p>}
            </div>
          </Disclosure>
        )}
      </div>
      <div className="foot-row">
        <Maker by={s.madeBy} />
      </div>
    </article>
  )
}

/** The Skills tab: a skill appears only when the server proved an agent wrote it (`GET /api/vault/library?kind=skill`). Nothing here
 *  is built in, so today the list is empty and says so; the practice packs a team can pick are under Rules. */
export function SkillsTab({ onOpenRules }: { onOpenRules: () => void }): ReactElement {
  const { q, change } = useLibraryAddress()
  const { list, items } = useSkillList({ q, defaultSize: DEFAULT_SIZE, sizes: SKILL_SIZES })
  const page = items.page
  const onSearch = useCallback((text: string): void => change({ q: text }, true), [change])

  return (
    <div className="lib-tab">
      <div className="lib-toolbar">
        <LibrarySearch label="skills" value={q} onCommit={onSearch} />
      </div>

      <div className="lib-scroll">
        <div className="grouphd">
          <h2 className="bric" tabIndex={-1} data-paged-heading>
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
        {items.status === 'ready' && page && page.items.length === 0 &&
          (q ? (
            <div className="lib-state">No skills match “{q}”. Try a shorter word, or clear the search.</div>
          ) : (
            <div className="lib-state lib-empty">
              <p className="lib-empty-head">No skills yet.</p>
              <p>A skill appears here when an agent writes one. Nothing is shown that an agent did not make.</p>
              <button type="button" className="btn ghost" onClick={onOpenRules}>
                Practice packs you can pick for a team are under Rules
              </button>
            </div>
          ))}
        {items.status === 'ready' && page && page.items.length > 0 && (
          <div className="grid grid-skl" aria-busy={items.busy || undefined}>
            {page.items.map((s) => (
              <SkillCard key={s.id} s={s} />
            ))}
          </div>
        )}
      </div>

      <Pagination list={list} label="Skills" busy={items.busy && items.status === 'ready'} />
    </div>
  )
}
