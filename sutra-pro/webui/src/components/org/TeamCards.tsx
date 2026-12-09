/** TeamCards — the Agent Org team cards above the graph (ports orgchart_view.teamCardsHtml). Each card
 *  shows a team's name, its purpose, its live state and its five function agents; the whole card opens
 *  the team's own page in the app (/team/<id>), never the old server page. */
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { StatusDot } from '../shell/StatusDot'
import { useQuietTeams, useTeamList } from '../../hooks/useTeamList'
import { teamRoute } from '../../lib/routes'

export function TeamCards(): ReactElement | null {
  const { status, teams: listed } = useTeamList()
  const teams = useQuietTeams(listed)
  if (status === 'loading') return <p className="orgcards-note">Loading your teams…</p>
  if (status === 'error') return <p className="orgcards-note">Could not load your teams right now.</p>
  if (teams.length === 0) return <p className="orgcards-note">No teams yet. Start a project and its team shows here.</p>
  return (
    <div className="orgcards" aria-label="Teams">
      {teams.map((t) => (
        <Link key={t.id} className="orgcard" to={teamRoute(t.id)} data-dept={t.id} aria-label={`${t.name}, ${t.word}. Open its team page`}>
          <span className="orgcardhead">
            <b className="orgname" title={t.name}>{t.name}</b>
            <span className="orgstate">
              <StatusDot tone={t.tone} decorative />
              {t.word}
            </span>
          </span>
          {t.purpose && <span className="orgpurpose">{t.purpose}</span>}
          {t.functions.length > 0 && (
            <span className="orgagents">
              {t.functions.map((f) => (
                <span key={f.fn} className="orgagent">
                  <StatusDot tone={f.tone} small decorative />
                  {f.who}
                  <small>{f.word}</small>
                </span>
              ))}
            </span>
          )}
        </Link>
      ))}
    </div>
  )
}
