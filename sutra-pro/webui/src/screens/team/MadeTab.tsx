import type { ReactElement } from 'react'
import type { ChatRow, DocFile, TeamState } from '../../api/teamRun'
import { fileHref } from '../../api/teamRun'
import type { ArtifactsRead } from '../../hooks/useTeamRun'
import { ActivityLog } from './ActivityLog'
import { RunBoard } from './RunBoard'
import { RunTemplates } from './RunTemplates'
import { PartCard, PartSkeleton } from './PartCard'
import { TeamAvatar } from './TeamAvatar'
import { isAsking, isReady, isRunning, noun, planGroups, stage, titleOf } from './phase'
import { partPhases } from './partPhases'
import type { TeamAsks } from './phase'

const FORM_MARK: Record<string, string> = { page: '▣', doc: '¶', image: '◩', data: '{ }' }

interface Download {
  key: string
  label: string
  href: string
  who: 'mira'
}

/** The files the run wrote that are downloads: each design document's markdown, or the run's document file(s). */
function downloads(s: TeamState, dept: string, run: string | undefined): Download[] {
  const docs: DocFile[] = s.docsetFiles
  if (docs.length) return docs.map((d) => ({ key: d.md, label: `The ${d.label} (markdown)`, href: fileHref(dept, d.md, run), who: 'mira' }))
  return s.files.map((f) => ({ key: f, label: f.endsWith('.docx') ? 'The Word file' : 'The document (markdown)', href: fileHref(dept, f, run), who: 'mira' }))
}

/** "How it was made": the output as a block per part with the teammate on it tagged (placeholders while the plan is still being
 *  written), what the team made, what you got, and the team's own log. */
export function MadeTab({
  dept,
  run,
  state,
  chat,
  asks,
  artifacts,
  onOpenPart,
  onOpenArt,
}: {
  dept: string
  run: string | undefined
  state: TeamState
  chat: ChatRow[]
  /** The team's open items (useTeamAsks): a question only they hold still means the team is waiting. */
  asks: TeamAsks
  artifacts: ArtifactsRead
  onOpenPart: (sec: string) => void
  onOpenArt: (name: string) => void
}): ReactElement {
  const running = isRunning(state)
  const asking = isAsking(state, chat, asks)
  const groups = planGroups(state)
  const waiting = running || asking
  let n = 0
  const files = downloads(state, dept, run)
  const made = artifacts.list?.deliverables ?? []
  const records = artifacts.list?.records ?? 0
  return (
    <div className="team-made">
      <div className="team-map">
        <div className="team-map-head">
          <span className="team-kicker">{noun(state)}</span>
          <h2 className="bric trunc">{titleOf(state, chat)}</h2>
        </div>
        {groups.length > 0 ? (
          partPhases(groups).map((ph) => (
            <section key={ph.key} className="team-phase-block">
              {ph.label && <h3 className="team-phase">{ph.label}</h3>}
              {ph.groups.map((g) => (
                <div key={g.key ?? 'all'}>
                  {g.key && ph.key !== 'page' && <h4 className="team-group">{g.label}</h4>}
                  <div className="team-parts">
                    {g.parts.map((p) => (
                      <PartCard key={p.sec} part={p} index={++n} waiting={waiting} onOpen={onOpenPart} />
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))
        ) : waiting ? (
          <PartSkeleton running={running} planning={stage(state) > 0} />
        ) : (
          <p className="team-none">No parts yet.</p>
        )}
      </div>

      {(made.length > 0 || records > 0) && (
        <section className="team-section" aria-labelledby="team-made-h">
          <h3 id="team-made-h" className="team-kicker">
            What the team made
          </h3>
          <ul className="team-arts">
            {made.map((d) => (
              <li key={d.name}>
                <button type="button" className="team-art" onClick={() => onOpenArt(d.name)}>
                  <span className="team-form" aria-hidden="true">
                    {FORM_MARK[d.form] ?? '◇'}
                  </span>
                  <span className="team-art-text">
                    <b className="trunc">{d.label}</b>
                    <small className="trunc">{`${d.version ? `version ${d.version} · ` : ''}${d.file.split('/').pop() ?? ''}`}</small>
                  </span>
                </button>
              </li>
            ))}
            {records > 0 && (
              <li>
                <div className="team-art records">
                  <span className="team-form" aria-hidden="true">
                    ✓
                  </span>
                  <span className="team-art-text">
                    <b className="trunc">Proof and records</b>
                    <small className="trunc">{`${records} file${records === 1 ? '' : 's'}: screenshots, checks and the team's notes`}</small>
                  </span>
                </div>
              </li>
            )}
          </ul>
        </section>
      )}
      {artifacts.failed && !artifacts.list && <p className="team-none">What the team made could not be read. It will try again.</p>}

      {files.length > 0 && (
        <section className="team-section" aria-labelledby="team-got-h">
          <h3 id="team-got-h" className="team-kicker">
            {isReady(state) || state.saved ? 'What you got' : 'Ready so far'}
          </h3>
          <ul className="team-docs">
            {files.map((f) => (
              <li key={f.key}>
                <a className="team-doc" href={f.href} download>
                  <TeamAvatar who={f.who} size={22} />
                  <span className="trunc">{f.label}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <RunTemplates dept={dept} run={run} live={running} />

      <RunBoard dept={dept} run={run} live={running} />

      <ActivityLog state={state} />
    </div>
  )
}
