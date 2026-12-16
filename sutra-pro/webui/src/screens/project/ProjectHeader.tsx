import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { continueProject, deptOf, pauseProject, stopProject, type AuditRow, type ProjectSnapshot } from '../../api/project'
import { saveAsRecipe } from '../../api/recipes'
import { BadgeAnchor } from '../../components/ui/BadgeAnchor'
import { Pill } from '../../components/ui/Pill'
import type { PillTone } from '../../components/ui/Pill'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'
import { useNeedsYouCount } from '../../hooks/useNeedsYouCount'
import { useTeamList } from '../../hooks/useTeamList'
import { isTeamId, teamRoute } from '../../lib/routes'
import { FINAL, POLICY_WORDS, STATUS_WORDS, clean, sentence, stopWords, word } from './projectText'
import { useCrumb } from '../team/crumb'
import { useControl } from './useControl'
import { decisionRows } from './decisions'
import { projectLiveLine } from './liveLine'
import { projectQuiet, quietStatusWord } from './quiet'
import { useQuiet } from './useProjectQuiet'
import { LiveLineButton } from './LiveLineButton'
import { ProjectMenu } from './ProjectMenu'

const STATUS_TONE: Record<string, PillTone> = {
  planning: 'building',
  awaiting_approval: 'waiting',
  running: 'building',
  reviewing: 'building',
  done: 'done',
  done_with_open_items: 'done',
  stopped: 'waiting',
  failed: 'waiting',
}

/** The project header (project_view.js `header` + `whyHtml`): the title, the status in the owner's
 *  words, the parts bar, the spend, the live line (who is doing what; it opens "Decisions so far"), and the project controls —
 *  Pause/Continue and Stop everything, the "..." menu (Decide for me, Download all files, Copy folder path, Start over), with the
 *  failure policy in plain words. */
export function ProjectHeader({
  snapshot,
  audit,
  reload,
  onToggleChat,
  chatOpen,
  onAgentView,
}: {
  snapshot: ProjectSnapshot
  /** Every audit row of the project (the page reads them all): "Decisions so far" is drawn from them. */
  audit?: AuditRow[]
  reload: () => void
  onToggleChat?: () => void
  chatOpen?: boolean
  /** opens the Agent view panel (every message and call of the plan) */
  onAgentView?: () => void
}): ReactElement {
  const navigate = useNavigate()
  const attention = useNeedsYouCount()
  const quiet = useQuiet()
  const { busy, error, run } = useControl(reload)
  const { teams } = useTeamList()
  const [note, setNote] = useState('')
  const p = snapshot.project
  const name = clean(p.title) || 'A project'
  const final = FINAL.indexOf(p.status) >= 0
  const paused = p.paused === true && !final
  const asking = (snapshot.questions ?? []).length > 0 && (p.status === 'running' || p.status === 'reviewing')
  const statusWord = asking ? 'Waiting for your answer' : quietStatusWord(word(STATUS_WORDS, p.status, 'Working'), snapshot, quiet)
  const tone: PillTone = paused || projectQuiet(snapshot, quiet) !== null ? 'waiting' : (STATUS_TONE[p.status] ?? 'building')
  const held = paused && (snapshot.cards ?? []).some((c) => clean(c.kind) === 'scope_violation')

  const steps = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  const partsDone = steps.filter((n) => n.state === 'done').length
  const partsTotal = steps.length
  const usd = Number.isFinite(snapshot.spend?.usd) ? (snapshot.spend!.usd as number) : 0
  const budgetUsd = Number.isFinite(p.budget_usd) && (p.budget_usd as number) > 0 ? (p.budget_usd as number) : 0

  const request = clean(snapshot.request)
  const showRequest = request && request !== name && request.length > name.length - 1
  const why = clean(p.stop_reason)
  const showWhy = why && ['stopped', 'failed', 'done_with_open_items', 'done'].includes(p.status)
  const live_over = final
  const dept = deptOf(snapshot)
  // above the title: the section and the team the plan runs in ("Clients / sutra-pulse"); never the title again
  const crumb = useCrumb(isTeamId(dept) ? dept : undefined, name)
  const line = projectLiveLine(snapshot, (id) => teams.find((t) => t.id === id)?.name ?? '', quiet)
  const moments = useMemo(() => decisionRows(audit, snapshot.nodes, p), [audit, snapshot.nodes, p])

  return (
    <header className="proj-head proj-head-rich">
      <div className="ph-row">
        <div className="ph-left">
          {crumb && <div className="ph-crumb trunc">{crumb}</div>}
          <h1 className="ph-title bric">{name}</h1>
        </div>

        <div className="ph-mid">
          <Pill tone={tone} dot>
            {statusWord}
            {paused ? ' (paused)' : ''}
          </Pill>
          {partsTotal > 0 ? (
            <ProgressBar done={partsDone} total={partsTotal} label={`${partsDone} of ${partsTotal} parts`} />
          ) : (
            <span className="ph-budget">Planning the parts</span>
          )}
          <span className="ph-budget">
            {budgetUsd > 0 ? `$${usd.toFixed(2)} of $${budgetUsd}` : `$${usd.toFixed(2)} spent`}
          </span>
          {!live_over && (
            <span className="ph-live" role="status">
              Live
            </span>
          )}
        </div>

        <div className="ph-right tb">
          <button
            type="button"
            className="iconbtn ctl ctl-icon"
            aria-label={attention > 0 ? `Attention, ${attention} waiting` : 'Attention'}
            onClick={() => navigate('/attention')}
          >
            <BadgeAnchor icon="bell" count={attention} />
          </button>
          {isTeamId(dept) && (
            <Link className="btn ghost ctl ph-team" to={teamRoute(dept)}>
              Open the team
            </Link>
          )}
          <button
            type="button"
            className="btn ghost ctl ph-agentview"
            title="Every message and call"
            onClick={(e) => {
              e.currentTarget.focus()
              onAgentView?.()
            }}
          >
            Agent view
          </button>
          <button
            type="button"
            className={`btn ghost ctl ph-chat${chatOpen ? ' active' : ''}`}
            aria-pressed={chatOpen}
            onClick={onToggleChat}
          >
            <Avatar initials="I" color={AGENT_COLOR.identity} size={26} />
            Chat with Identity
          </button>
          <ProjectMenu dept={isTeamId(dept) ? dept : undefined} decideForMe={p.decide_for_me === true} partsDone={partsDone} onNote={setNote} onReset={reload} />
        </div>
      </div>

      <div className="ph-livebar">
        <LiveLineButton line={line} feed={{ status: 'ready', rows: moments }} />
      </div>

      <div className="ph-controls">
        {!final && !held && (
          <button
            type="button"
            className="btn ghost"
            disabled={busy !== null}
            onClick={() => run('pause', () => pauseProject(p.id, paused))}
          >
            {busy === 'pause' ? 'Sending…' : paused ? 'Continue' : 'Pause'}
          </button>
        )}
        {!final && (
          <button
            type="button"
            className="btn danger"
            disabled={busy !== null}
            onClick={() => run('stop', () => stopProject(p.id))}
          >
            {busy === 'stop' ? 'Stopping…' : 'Stop everything'}
          </button>
        )}
        {(p.status === 'stopped' || p.status === 'failed' || p.status === 'done_with_open_items') && (
          // D694: the steps that did not finish go on from where their runs stopped, with their charter, workflows and files
          <button
            type="button"
            className="btn"
            disabled={busy !== null}
            onClick={() => run('continue', () => continueProject(p.id))}
          >
            {busy === 'continue' ? 'Sending…' : 'Continue from where it stopped'}
          </button>
        )}
        {final && (
          <button
            type="button"
            className="btn ghost"
            disabled={busy !== null}
            onClick={() =>
              // the draft must ride with the navigation: Recipes opens its editor prefilled from
              // it (api/recipeDraft.ts -> RecipesScreen). Navigating bare throws the draft away.
              run('recipe', () => saveAsRecipe(p.id).then((draft) => navigate('/recipes', { state: { recipeDraft: draft } })))
            }
          >
            {busy === 'recipe' ? 'Saving…' : 'Save as a recipe'}
          </button>
        )}
        {p.failure_policy && (
          <span className="ph-policy">
            {word(POLICY_WORDS, p.failure_policy, '')}
            {p.decide_for_me ? '. Sutra answers the questions it may for you.' : '.'}
          </span>
        )}
      </div>

      {held && (
        <p className="ph-note" role="status">
          It is held until you answer the question below about files. It goes on when you do.
        </p>
      )}
      {showWhy && (
        <p className="pw-why ph-why" role="status">
          <b>Why:</b> {sentence(stopWords(why, null))}
        </p>
      )}
      {showRequest && (
        <details className="ph-request">
          <summary>Your request</summary>
          <p>{request}</p>
        </details>
      )}
      {note && (
        <p className="ph-note" role="status">
          {note}
        </p>
      )}
      {error && (
        <p className="pw-err" role="alert">
          {error}
        </p>
      )}
    </header>
  )
}
