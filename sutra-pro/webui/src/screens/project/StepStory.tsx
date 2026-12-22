import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import type { TeamAgent } from '../../api/chat'
import { fetchLibraryUses, fetchMade, fetchStory } from '../../api/agentStory'
import type { LibraryUse, MadeFile, Story, StoryRow } from '../../api/agentStory'
import { Avatar } from '../../components/ui/Avatar'
import { ClampText } from '../../components/ui/ClampText'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { resultOf } from '../../api/auditScores'
import type { AuditScores } from '../../api/auditScores'
import { libraryRoute } from '../../lib/routes'
import { libraryEntry } from '../library/libraryParams'
import { tooFewWords } from '../library/ActionChip'
import { ArtifactDialog } from './ArtifactDialog'
import { FileChip, StepScores } from './AuditScores'
import { colorOfAgent } from './agentCopy'
import { shortTime } from './AgentLog'
import { GROUPS, GROUP_WORD, madeSub } from './madeWords'
import type { StepRun } from './StepAgents'
import { useAuditScores } from './useAuditScores'
import './step-story.css'

/** Lines of a step's story to a page. */
export const STORY_PAGE = 12

type Read<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

/** One GET, read once when the step's run is known; a refusal is said, never an empty list. */
function useRead<T>(get: () => Promise<T>, deps: readonly unknown[], failed: string): Read<T> {
  const [read, setRead] = useState<Read<T>>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    setRead({ status: 'loading' })
    get().then(
      (data) => alive && setRead({ status: 'ready', data }),
      (e: unknown) => alive && setRead({ status: 'error', message: e instanceof Error && e.message ? e.message : failed }),
    )
    return () => {
      alive = false
    }
    
  }, deps)
  return read
}

/** The rows of a run's chat that an agent of THIS run said, oldest first: a function or a builder, never the owner or the system. */
export function storyLines(rows: readonly StoryRow[], agents: readonly TeamAgent[]): Array<{ row: StoryRow; agent: TeamAgent }> {
  const by = new Map(agents.map((a) => [a.agent, a] as [string, TeamAgent]))
  return rows.flatMap((row) => {
    const agent = by.get(row.who)
    return agent ? [{ row, agent }] : []
  })
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** The lines of a step: who did what, in the order the run wrote it, each agent tag opening that agent's record. The line of an agent that works
 *  now (its row is live, or the run names it in `live`) is its newest one and it breathes; an agent that works now and has said nothing yet gets
 *  the line "Using <tool>" when the run named a tool. */
function Lines({ story, run, onPick }: { story: Story; run: StepRun; onPick: (a: TeamAgent) => void }): ReactElement {
  const lines = storyLines(story.rows, run.agents)
  const pager = usePagedList({ total: lines.length, defaultSize: STORY_PAGE })
  const heading = useRef<HTMLHeadingElement>(null)
  const working = (a: TeamAgent): boolean => a.live || story.live.some((l) => l.key === a.agent)
  const lastOf = new Map<string, number>()
  lines.forEach((l, i) => lastOf.set(l.agent.agent, i))
  const silent = run.agents.filter((a) => working(a) && !lastOf.has(a.agent))
  if (lines.length === 0 && silent.length === 0) return <p className="ss-note">No agent has said anything on this step yet.</p>
  return (
    <section aria-labelledby={`ss-h-${run.run}`}>
      <h4 id={`ss-h-${run.run}`} className="ss-kicker" ref={heading} tabIndex={-1}>
        What happened
      </h4>
      <ol className="ss-lines">
        {pageSlice(lines, pager).map(({ row, agent }, k) => {
          const i = pager.offset + k
          const live = working(agent) && lastOf.get(agent.agent) === i
          return (
            <li key={`${row.id}-${i}`} className={`ss-line${live ? ' live' : ''}`}>
              <button type="button" className="ss-tag" onClick={() => onPick(agent)} aria-label={`${agent.label}: open everything it did`}>
                <Avatar initials={(agent.label.charAt(0) || '?').toUpperCase()} color={colorOfAgent(agent.agent)} size={18} />
                <span className="ss-who">{agent.label}</span>
              </button>
              <span className="ss-text">
                <ClampText text={oneLine(row.text)} lines={3} />
              </span>
              <span className="ss-time">{shortTime(row.t)}</span>
            </li>
          )
        })}
        {pager.page >= pager.pages && silent.map((a) => {
          const tool = story.live.find((l) => l.key === a.agent)?.tool ?? ''
          return (
            <li key={`live-${a.agent}`} className="ss-line live">
              <button type="button" className="ss-tag" onClick={() => onPick(a)} aria-label={`${a.label}: open everything it did`}>
                <Avatar initials={(a.label.charAt(0) || '?').toUpperCase()} color={colorOfAgent(a.agent)} size={18} />
                <span className="ss-who">{a.label}</span>
              </button>
              <span className="ss-text">{tool ? `Using ${tool}` : 'Working'}</span>
              <span className="ss-time" />
            </li>
          )
        })}
      </ol>
      <Pagination list={pager} label="What happened" headingRef={heading} />
    </section>
  )
}

const ACTION_WORD: Record<string, string> = { created: 'Made new', extended: 'Extended', reused: 'Reused', generic: 'Generic' }

/** The library entries the step's run used: what was done with each (reused, extended, made new), the entry and its version, the section it filled
 *  and the workflow that asked. Read from `GET /api/run-templates`; a run that used none says so. Each row is a link to the entry in the Library
 *  (the template's own page, D803), with why the router chose it and, when the need was thin, that it had too few facts: what a run records of its library use is its templates. */
function Library({ uses }: { uses: LibraryUse[] }): ReactElement {
  if (uses.length === 0) return <p className="ss-note">It used nothing from the library.</p>
  return (
    <ul className="ss-items">
      {uses.map((u, i) => (
        <li key={`${u.workflow}-${u.section}-${i}`}>
          <Link className="ss-item ss-open" to={libraryRoute({ tab: 'templates', entry: libraryEntry(u.template, u.version) })} title="Open it in the Library">
            <span className="ss-chip" data-action={u.action}>
              {ACTION_WORD[u.action] ?? u.action}
            </span>
            <span className="ss-item-text">
              <b className="trunc" title={u.template}>
                {u.template}
                {u.version ? ` v${u.version}` : ''}
              </b>
              <small className="trunc">{[u.section, u.workflow].filter(Boolean).join(' · ')}</small>
              {u.reason && <small className="ss-why">{u.reason}</small>}
              {u.tooFewFacts && <small className="ss-why">{tooFewWords(u.tooFewFacts)}</small>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** The files the step's run made, in groups, each with the result Audit wrote for it when it judged one; a click opens the file in the shared viewer. */
function Made({ files, scores, onOpen }: { files: MadeFile[]; scores: AuditScores | null; onOpen: (f: MadeFile) => void }): ReactElement {
  if (files.length === 0) return <p className="ss-note">It has made no file yet.</p>
  return (
    <div className="ss-made">
      {GROUPS.filter((g) => files.some((f) => f.group === g)).map((g) => (
        <div key={g}>
          <h5 className="ss-sub">{GROUP_WORD[g]}</h5>
          <ul className="ss-items">
            {files
              .filter((f) => f.group === g)
              .map((f) => (
                <li key={f.file}>
                  <button type="button" className="ss-item ss-open" onClick={() => onOpen(f)}>
                    <span className="ss-item-text">
                      <b className="trunc" title={f.name}>
                        {f.name}
                      </b>
                      <small className="trunc">{madeSub(f)}</small>
                    </span>
                    <FileChip result={resultOf(scores, f.file)} />
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function Slot<T>({ read, children }: { read: Read<T>; children: (data: T) => ReactElement }): ReactElement {
  if (read.status === 'loading')
    return (
      <p className="ss-note" role="status">
        Reading…
      </p>
    )
  if (read.status === 'error')
    return (
      <p className="ss-note" role="alert">
        {read.message}
      </p>
    )
  return children(read.data)
}

/** What a step's expansion shows under its agent tags: the story of the run's agents, what the judge and Audit scored (the plan's score with the gate
 *  marked, each workflow's score), the library entries it used, and the files it made, each with Audit's result. Each part is its own read, so one that
 *  fails says so without hiding the others. */
export function StepStory({ run, onPick }: { run: StepRun; onPick: (a: TeamAgent) => void }): ReactElement {
  const story = useRead(() => fetchStory(run.dept, run.run), [run.dept, run.run], 'What the agents said could not be read.')
  const library = useRead(() => fetchLibraryUses(run.dept, run.run), [run.dept, run.run], 'The library entries could not be read.')
  const made = useRead(() => fetchMade(run.dept, run.run), [run.dept, run.run], 'The files could not be read.')
  const scores = useAuditScores(run.dept, run.run)
  const scored = scores.status === 'ready' ? scores.data : null
  const [open, setOpen] = useState<MadeFile | null>(null)
  return (
    <div className="ss">
      <Slot read={story}>{(s) => <Lines story={s} run={run} onPick={onPick} />}</Slot>
      <section aria-label="Score">
        <h4 className="ss-kicker">Score</h4>
        <Slot read={scores}>{(s) => <StepScores scores={s} />}</Slot>
      </section>
      <section aria-label="Library">
        <h4 className="ss-kicker">Library</h4>
        <Slot read={library}>{(u) => <Library uses={u} />}</Slot>
      </section>
      <section aria-label="Files it made">
        <h4 className="ss-kicker">Files it made</h4>
        <Slot read={made}>{(f) => <Made files={f} scores={scored} onOpen={setOpen} />}</Slot>
      </section>
      {open && <ArtifactDialog dept={run.dept} run={run.run} file={open.file} title={open.name} result={resultOf(scored, open.file)} onClose={() => setOpen(null)} />}
    </div>
  )
}
