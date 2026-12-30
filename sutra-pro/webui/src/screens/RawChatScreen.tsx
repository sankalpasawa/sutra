import type { ReactElement, ReactNode } from 'react'
import { fetchResume } from '../api/rawchat'
import { AgentSession } from '../components/session/AgentSession'
import { Button, LinkButton } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { Select } from '../components/ui/controls'
import { Find } from './library/pieces'
import { CallList } from './raw/CallList'
import { CallPane, PaneHead, Whose, WritingPane } from './raw/CallPane'
import { useNames } from './raw/useNames'
import { useRawChat } from './raw/useRawChat'
import type { RawChat } from './raw/useRawChat'
import { callerOf, callerText, runName } from './raw/words'
import type { Names } from './raw/useNames'
import { count, usd } from './reports/words'
import '../styles/rawchat.css'

const NO_ONE: ReadonlyArray<{ fn: string; calls: number }> = []

/** Raw chat: every word that went between the app and the models in a run. The calls stand at the left; one of them, or the whole session of its agent, at the right. */
export function RawChatScreen(): ReactElement {
  const rc = useRawChat()
  const { teams, asked, ask, list } = rc
  const answer = list.list
  const names = useNames(asked.team, answer?.run ?? '', answer?.fns ?? NO_ONE)
  const nobody = teams.status === 'ready' && teams.data.length === 0
  const gone = teams.status === 'ready' && !nobody && !teams.data.some((t) => t.id === asked.team)
  return (
    <Page
      label="Raw chat"
      title="Raw chat"
      flush
      fixed
      h1="Every word between the app and the models."
      sub={answer && answer.total > 0 && `${count(answer.total, 'call')} in this run${answer.usd > 0 ? `, ${usd(answer.usd)} at API prices` : ''}.`}
      tools={!nobody && teams.status === 'ready' && <Tools rc={rc} names={names} />}
    >
      {teams.status === 'loading' ? (
        <Quiet>
          <Waiting rows={8} label="Loading the projects" />
        </Quiet>
      ) : teams.status === 'failed' ? (
        <Quiet>
          <Failed title="The projects could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={teams.again} />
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
          <Failed title="The calls could not be read" text={asked.run ? 'Sutra Pro did not answer, or this run is not here any more.' : 'Sutra Pro did not answer. Nothing is lost.'} onRetry={rc.reload} />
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

const Quiet = ({ children }: { children: ReactNode }): ReactElement => <div className="rc-quiet">{children}</div>

function Tools({ rc, names }: { rc: RawChat; names: Names }): ReactElement {
  const { teams, runs, asked, ask, list } = rc
  const answer = list.list
  const shown = asked.run || (answer?.run ?? '')
  const rows = runs.data ?? []
  const known = rows.some((r) => r.id === shown)
  const who = [...(answer?.fns ?? [])].sort((a, b) => Number(/^W/.test(a.fn)) - Number(/^W/.test(b.fn)))
  return (
    <>
      <Select small width={180} label="Project" value={asked.team} onChange={(team) => ask({ team })} options={(teams.data ?? []).map((t) => ({ value: t.id, label: t.name }))} />
      <Select small width={180} label="Run" value={shown} disabled={rows.length === 0} onChange={(run) => ask({ run })} options={[...(known ? [] : [{ value: shown, label: runs.status === 'loading' ? 'Loading the runs' : shown ? 'This run' : 'No run yet' }]), ...rows.map((r) => ({ value: r.id, label: runName(r) }))]} />
      <Select small width={150} label="Who" value={asked.fn} onChange={(fn) => ask({ fn })} options={[{ value: '', label: 'Everyone' }, ...(asked.fn && !who.some((f) => f.fn === asked.fn) ? [{ value: asked.fn, label: callerText(callerOf(asked.fn, names)) }] : []), ...who.map((f) => ({ value: f.fn, label: `${callerText(callerOf(f.fn, names))} (${f.calls})` }))]} />
      {runs.status === 'failed' && (
        <span className="k-t13 k-m" role="alert">
          The other runs could not be read.{' '}
          <button type="button" className="k-lk blue" onClick={runs.again}>
            Try again
          </button>
        </span>
      )}
      <span className="k-gr" />
      {answer?.total !== 0 && <Find label={answer ? `Find a word in all ${count(answer.total, 'call')}` : 'Find a word in all calls'} value={asked.q} width={280} onCommit={(q) => ask({ q }, true)} />}
    </>
  )
}

function Body({ rc, names }: { rc: RawChat; names: Names }): ReactElement {
  const { asked, list, pick, call, whole } = rc
  const live = pick && 'live' in pick ? pick.live : ''
  const agent = live || (call.data?.fn ?? '')
  const writing = rc.writing.find((a) => a.name === live)
  const head = { whole, onWhole: rc.setWhole, onBack: () => rc.open(null) }
  const who = callerOf(agent, names)
  const made = list.list?.fns.find((f) => f.fn === agent)?.calls
  const pane = (): ReactElement => {
    if (!live && call.status === 'loading') return <div className="rc-quiet"><Waiting rows={6} label="Loading the call" /></div>
    if (!live && call.status === 'failed') return <Failed title="This call could not be read" text="Sutra Pro did not answer." onRetry={call.again} />
    if (!live && !call.data)
      return (
        <Nothing title="This call is not in this run">
          <Button onClick={() => rc.open(null)}>Show the newest one</Button>
        </Nothing>
      )
    if (whole)
      return (
        <>
          <PaneHead {...head} who={who} live={Boolean(writing)} title={`${who.name}, from the first word on`} sub={<>{who.tag && <><Whose who={who} />, </>}{made ? count(made, 'call') : 'in this run'}</>} />
          <div className="rc-session">
            <AgentSession key={`${asked.team}:${asked.run}:${agent}`} deptId={asked.team} runId={(asked.run || list.list?.run) ?? undefined} agent={agent} />
          </div>
        </>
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
    return <CallPane key={call.data!.id} call={call.data!} resume={() => fetchResume(asked.team, asked.run || (list.list?.run ?? ''), call.data!)} names={names} needle={asked.q} head={(title, sub, from) => <PaneHead {...head} who={from} title={title} sub={sub} />} />
  }
  return (
    <div className={`rc${rc.picked ? ' open' : ''}`}>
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
            <p className="k-t13 k-m rc-note" role="status">
              The list could not be read again.{' '}
              <button type="button" className="k-lk blue" onClick={rc.reload}>
                Try again
              </button>
            </p>
          )
        }
      />
      <article className="rc-pane" aria-label="The open one">
        {pane()}
      </article>
    </div>
  )
}
