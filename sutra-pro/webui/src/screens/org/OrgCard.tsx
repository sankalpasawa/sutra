import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { chatHitHref } from '../../components/chat/hitlink'
import { FindBox } from '../../components/ui/controls'
import { GroupHead } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { foundIn } from './useOrgFind'
import type { OrgFind } from './useOrgFind'
import type { OrgGroup, OrgTeam } from './teams'

export const FIND = 'Find a team or its work'

/** The name of a team, with a dot while its chat has something you have not read. */
export const TeamName = ({ t, strong }: { t: OrgTeam; strong?: boolean }): ReactElement => (
  <span className="k-row org-name">
    <span className={strong ? 'k-b5 k-ell' : 'k-ell'} title={strong ? t.name : undefined}>{t.name}</span>
    {t.news && <i className="org-dot" role="img" aria-label="has a message you have not read" title="A message you have not read" />}
  </span>
)

/** What was said in chats about the words you look for. */
export function FoundChats({ find }: { find: OrgFind }): ReactElement | null {
  if (find.chats.length === 0) return null
  return (
    <section aria-label="In chats">
      <GroupHead n={find.chats.length}>In chats</GroupHead>
      {find.chats.map((c) => (
        <Link key={`${c.sessionId}:${c.messageId ?? ''}`} to={chatHitHref(c.sessionId, c.messageId)} className="org-row two">
          <span className="k-gr">
            <span className="k-ell">{c.title}</span>
            <small className="k-ell">{c.snippet}</small>
          </span>
        </Link>
      ))}
    </section>
  )
}

/** Every team by its name, in the same groups as the circles beside it; to point at a row lights its circle. */
export function OrgCard({ groups, find, onOpen, onLight }: { groups: readonly OrgGroup[]; find: OrgFind; onOpen: (id: string) => void; onLight: (id: string) => void }): ReactElement {
  const shown = foundIn(groups, find.hits)
  return (
    <section className="org-card" aria-label="Every team">
      <FindBox label={FIND} value={find.query} onChange={find.setQuery} />
      <div className="org-rows">
        {shown.map((g) => (
          <section key={g.id} aria-label={g.name}>
            <GroupHead end={<span className="n k-num">{g.teams.length}</span>}>{g.name}</GroupHead>
            {g.teams.map((t) => {
              const why = find.hits?.get(t.id)
              return (
                <button key={t.id} type="button" className={`org-row${why ? ' two' : ''}`} title={`${t.name}, ${t.says}${t.purpose ? `. ${t.purpose}` : ''}`} onClick={() => onOpen(t.id)} onPointerEnter={() => onLight(t.id)} onPointerLeave={() => onLight('')} onFocus={() => onLight(t.id)} onBlur={() => onLight('')}>
                  <Mark state={t.state} size={14} />
                  <span className="k-gr">
                    <TeamName t={t} />
                    {why && <small className="k-ell">{why}</small>}
                  </span>
                  <span className={`e k-num${t.open ? ' k-ask' : ''}`}>{t.word}</span>
                </button>
              )
            })}
          </section>
        ))}
        <FoundChats find={find} />
        {shown.length === 0 && find.chats.length === 0 && <p className="org-none">Nothing is called that, and no work or chat speaks of it.</p>}
      </div>
    </section>
  )
}
