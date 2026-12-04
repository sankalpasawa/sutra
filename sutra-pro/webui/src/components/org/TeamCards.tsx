/** TeamCards — the Agent Org team cards above the graph (ports orgchart_view.teamCardsHtml). Each card
 *  shows a team's name, its purpose, its live state and its five function agents; the whole card opens
 *  the team's agent view. */
import type { ReactElement } from 'react'
import { useOrgTeams } from '../../hooks/useOrgTeams'

export function TeamCards(): ReactElement | null {
  const { status, teams } = useOrgTeams()
  if (status === 'loading') return <p className="orgcards-note">Loading your teams…</p>
  if (status === 'error') return <p className="orgcards-note">Could not load your teams right now.</p>
  if (teams.length === 0) return <p className="orgcards-note">No teams yet. Start a project and its team shows here.</p>
  return (
    <div className="orgcards" aria-label="Teams">
      {teams.map((t) => (
        <a key={t.id} className="orgcard" href={t.href} data-dept={t.id} aria-label={`${t.name}, ${t.word}. Open its agent view`}>
          <span className="orgcardhead">
            <b className="orgname">{t.name}</b>
            <span className={`orgstate oc-${t.tone}`}>
              <i aria-hidden="true" />
              {t.word}
            </span>
          </span>
          {t.purpose && <span className="orgpurpose">{t.purpose}</span>}
          {t.functions.length > 0 && (
            <span className="orgagents">
              {t.functions.map((f) => (
                <span key={f.fn} className="orgagent">
                  <i className={`oc-dot oc-${f.tone}`} aria-hidden="true" />
                  {f.who}
                  <small>{f.word}</small>
                </span>
              ))}
            </span>
          )}
        </a>
      ))}
    </div>
  )
}
