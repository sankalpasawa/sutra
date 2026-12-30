import { useMemo } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { fetchResume } from '../api/rawchat'
import type { CallListResult } from '../api/rawchat'
import { when } from '../lib/when'
import { AgentSession } from '../components/session/AgentSession'
import type { People } from '../components/session/Talk'
import { Button, LinkButton } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { Select } from '../components/ui/controls'
import { useOwnProjects } from '../hooks/useOwnProjects'
import { rawRoute } from '../lib/routes'
import { Find } from './library/pieces'
import { CallList } from './raw/CallList'
import { CallPane, PaneHead, UnkeptPane, Whose, WritingPane } from './raw/CallPane'
import { useNames } from './raw/useNames'
import { useRawChat } from './raw/useRawChat'
import type { RawChat } from './raw/useRawChat'
import { began, callerOf, callerText, runOptions, share, tally } from './raw/words'
import type { Names } from './raw/useNames'
import type { Caller } from './raw/words'
import { several } from '../lib/words'
import '../styles/rawchat.css'

const NO_ONE: CallListResult['fns'] = []

/** Raw chat: every word that went between the app and the models in a run. The calls stand at the left; one of them, or the whole session of its agent, at the right. */
export function RawChatScreen(): ReactElement {
  const rc = useRawChat()
  const { asked, ask, list } = rc, { read: teams, again } = rc.teams
  const answer = list.list
  const names = useNames(asked.team, answer?.run ?? '', answer?.fns ?? NO_ONE)
  const nobody = teams.status === 'ready' && teams.data.length === 0
  const gone = teams.status === 'ready' && !nobody && !teams.data.some((t) => t.id === asked.team) && (answer ? answer.total === 0 : list.unknown)
  return (
    <Page
      label="Raw chat"
      title="Raw chat"
      flush
      fixed
      h1={answer?.unkept ? 'What the app and the models said to each other.' : 'Every word between the app and the models.'}
      sub={
        answer && (answer.total > 0 || answer.after !== null) && (
          <>
            {answer.total > 0 && tally(answer)} <Before rc={rc} after={answer.after} />
          </>
        )
      }
      tools={!nobody && teams.status === 'ready' && <Tools rc={rc} names={names} />}
    >
      {teams.status === 'loading' ? (
        <Quiet>
          <Waiting rows={8} label="Loading the projects" />
        </Quiet>
      ) : teams.status === 'failed' ? (
        <Quiet>
          <Failed title="The projects could not be read" error={teams.error} onRetry={again} />
        </Quiet>
      ) : nobody ? (
        <Quiet>
          <Nothing title="Nothing was said yet" text="Once a team has worked for you, every call it made to a model can be read here, word for word.">
            <LinkButton to="/" icon="plus">
              Ask for something
            </LinkButton>
          </Nothing>
        </Quiet>
      ) : gone ? (
        <Quiet>
          <Nothing title="This project is not here any more" text="Its calls went with it. Choose another one above." />
        </Quiet>
      ) : list.status === 'loading' ? (
        <Quiet>
          <Waiting rows={8} label="Loading the calls" />
        </Quiet>
      ) : !answer ? (
        <Quiet>
          <Failed title="The calls could not be read" error={list.error} onRetry={rc.reload} />
        </Quiet>
      ) : answer.matched === 0 && rc.writing.length === 0 ? (
        <Quiet>
          {answer.total === 0 ? (
            <Nothing title="Nothing was said yet" text={!answer.run ? 'This project has not run.' : answer.live ? 'The run has begun. Its first call stands here in a moment.' : 'This run ended before it asked a model anything.'} />
          ) : (
            <Nothing sign={<Icon name="search" size={22} />} title={asked.q ? `No call with “${asked.q}”` : 'No call of this agent in this run'} text={asked.q ? 'It looks in the prompts, the standing instructions and the replies.' : undefined}>
              <Button onClick={() => ask({ q: '', fn: '' })}>Show all calls</Button>
            </Nothing>
          )}
        </Quiet>
      ) : (
        <Body rc={rc} names={names} />
      )}
    </Page>
  )
}

/** A run that goes on from another begins with what that one knew. The calls of the other one are not repeated here. */
function Before({ rc, after }: { rc: RawChat; after: string | null }): ReactElement | null {
  if (after === null) return null
  const { read } = rc.runs, run = read.status === 'ready' ? read.data.find((r) => r.id === after) : undefined
  return (
    <>
      It went on from {run?.when ? `the run of ${began(run.when)}` : 'an earlier run'}.{' '}
      {run && (
        <Link className="k-lk blue" to={rawRoute({ team: rc.asked.team, run: after })}>
          Its calls stand there
        </Link>
      )}
    </>
  )
}

const Quiet = ({ children }: { children: ReactNode }): ReactElement => <div className="rw-quiet">{children}</div>

function Tools({ rc, names }: { rc: RawChat; names: Names }): ReactElement {
  const { asked, ask, list } = rc, { read: runs, again } = rc.runs, teams = rc.teams.read
  const answer = list.list
  const shown = asked.run || (answer?.run ?? '')
  const rows = runs.status === 'ready' ? runs.data : []
  const known = rows.some((r) => r.id === shown)
  const { nameOf } = useOwnProjects()
  const projects = (teams.status === 'ready' ? teams.data : []).map((t) => ({ value: t.id, label: nameOf(t) }))
  if (answer?.project.deleted && !projects.some((t) => t.value === asked.team)) projects.push({ value: asked.team, label: `${answer.project.name} (deleted)` })
  const readable = answer ? answer.total - answer.unkept : null
  const who = [...(answer?.fns ?? [])].sort((a, b) => Number(/^W/.test(a.fn)) - Number(/^W/.test(b.fn)))
  return (
    <>
      <Select small width={180} label="Project" value={asked.team} onChange={(team) => ask({ team })} options={projects} />
      <Select small width={300} label="Run" value={shown} disabled={rows.length === 0} onChange={(run) => ask({ run })} options={[...(known ? [] : [{ value: shown, label: runs.status === 'loading' ? 'Loading the runs' : shown ? 'This run' : 'No run yet' }]), ...runOptions(rows)]} />
      <Select small width={150} label="Who" value={asked.fn} onChange={(fn) => ask({ fn })} options={[{ value: '', label: 'Everyone' }, ...(asked.fn && !who.some((f) => f.fn === asked.fn) ? [{ value: asked.fn, label: callerText(callerOf(asked.fn, names)) }] : []), ...who.map((f) => ({ value: f.fn, label: `${callerText(callerOf(f.fn, names))} (${f.calls})` }))]} />
      {runs.status === 'failed' && (
        <span className="k-t13 k-m" role="alert">
          The other runs could not be read.{' '}
          <button type="button" className="k-lk blue" onClick={again}>
            Try again
          </button>
        </span>
      )}
      <span className="k-gr" />
      {readable !== 0 && <Find label={readable === 1 ? 'Find a word in the one call' : readable ? `Find a word in all ${several(readable, 'call')}` : 'Find a word in all calls'} value={asked.q} width={280} onCommit={(q) => ask({ q }, true)} />}
    </>
  )
}

function Body({ rc, names }: { rc: RawChat; names: Names }): ReactElement {
  const { asked, list, pick, unkept } = rc, { read: call, again } = rc.call, full = call.status === 'ready' ? call.data : null
  const live = pick && 'live' in pick ? pick.live : ''
  const agent = live || (unkept ? unkept.row?.fn : full?.fn) || ''
  const writing = rc.writing.find((a) => a.name === live)
  const who = callerOf(agent, names)
  const made = list.list?.fns.find((f) => f.fn === agent)
  const unread = !live && made !== undefined && made.unkept >= made.calls
  const whole = rc.whole && !unread
  const head = { whole, unread, onWhole: rc.setWhole, onBack: () => rc.open(null) }
  const people = useMemo<People>(() => ({ me: callerOf(agent, names), of: (key) => callerOf(key, names), flows: names.flows }), [agent, names])
  const pane = (): ReactElement => {
    if (unkept && !unkept.row)
      return (
        <Nothing title="This call is not in this part of the list">
          <Button onClick={() => rc.open(null)}>Show the newest one</Button>
        </Nothing>
      )
    if (!live && !unkept && call.status === 'loading') return <div className="rw-quiet"><Waiting rows={6} label="Loading the call" /></div>
    if (!live && !unkept && call.status === 'failed') return <Failed title="This call could not be read" error={call.error} onRetry={again} />
    if (!live && !unkept && !full)
      return (
        <Nothing title="This call is not in this run">
          <Button onClick={() => rc.open(null)}>Show the newest one</Button>
        </Nothing>
      )
    if (whole)
      return (
        <AgentSession
          key={`${asked.team}:${asked.run}:${agent}`}
          variant="page"
          deptId={asked.team}
          runId={(asked.run || list.list?.run) ?? undefined}
          agent={agent}
          people={people}
          head={({ since, whole: all, live: works }) => (
            <PaneHead
              {...head}
              who={who}
              live={works || Boolean(writing)}
              title={`${who.name}, ${all === null ? 'the whole session' : all ? 'from the first word on' : 'the newest part'}`}
              sub={
                <>
                  {[who.tag && <Whose key="whose" who={who} />, since && `since ${when(since)}`].filter(Boolean).map((x, i) => (i ? [', ', x] : x))}
                  {made && `${who.tag || since ? '. ' : ''}${share(made)}`}
                </>
              }
            />
          )}
        />
      )
    if (live)
      return writing ? (
        <>
          <PaneHead {...head} who={who} live title={`${who.name} writes`} sub={who.tag ? <Whose who={who} /> : 'now'} />
          <WritingPane agent={writing} who={who} needle={asked.q} />
        </>
      ) : (
        <Nothing title={`${who.name} has finished this answer`} text="It stands in the list as a call now.">
          <Button onClick={() => rc.open(null)}>Show the newest call</Button>
        </Nothing>
      )
    const over = (title: string, sub: ReactNode, from: Caller): ReactElement => <PaneHead {...head} who={from} title={title} sub={sub} />
    if (unkept) return <UnkeptPane call={unkept.row!} names={names} head={over} />
    return <CallPane key={full!.id} call={full!} resume={() => fetchResume(asked.team, asked.run || (list.list?.run ?? ''), full!)} names={names} needle={asked.q} head={over} />
  }
  return (
    <div className={`rw${rc.picked ? ' open' : ''}`}>
      <CallList
        list={list.list!}
        writing={rc.writing}
        pager={rc.pager}
        names={names}
        pick={pick}
        session={whole && agent ? agent : null}
        onOpen={rc.open}
        note={
          list.stale && (
            <p className="k-t13 k-m rw-note" role="status">
              The list could not be read again.{' '}
              <button type="button" className="k-lk blue" onClick={rc.reload}>
                Try again
              </button>
            </p>
          )
        }
      />
      <article className="rw-pane" aria-label="The open one">
        {pane()}
      </article>
    </div>
  )
}
