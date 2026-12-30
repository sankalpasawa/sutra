import type { ReactElement } from 'react'
import { useState } from 'react'
import { askedBefore, questionBody, retryTask } from '../../api/attention'
import type { HeadsUpRow } from '../../api/attention'
import { errorWords } from '../../api/client'
import { continueGuard } from '../../api/limits'
import type { LimitNews } from '../../api/limits'
import { fetchProjectSnapshot } from '../../api/project'
import type { ProjectSnapshot } from '../../api/project'
import { actionRefusal, continueTask } from '../../api/teamActions'
import { Button, LinkButton } from '../../components/ui/Button'
import { Mark } from '../../components/ui/Mark'
import { routeOfRef } from '../../lib/routes'
import { day, clock, howLong } from '../../lib/when'
import { ProjectOver } from '../project/ProjectOver'

import { useGate } from '../../hooks/useGate'
import { knownStop, unanswered, whyStopped } from './entries'
import { useRunFacts } from './useRunFacts'
import { useWhose } from './useWhose'

/** One press at a time, and the words when it was refused. */
function usePress(): { busy: string; refused: string; press: (name: string, act: () => Promise<void>, words: (err: unknown) => string) => void } {
  const [busy, setBusy] = useState('')
  const [refused, setRefused] = useState('')
  const press = (name: string, act: () => Promise<void>, words: (err: unknown) => string): void => {
    if (busy) return
    setBusy(name)
    setRefused('')
    act()
      .catch((err: unknown) => setRefused(words(err)))
      .finally(() => setBusy(''))
  }
  return { busy, refused, press }
}

const Refused = ({ text }: { text: string }): ReactElement | null =>
  text ? (
    <p className="k-bad k-t13" role="alert">
      {text}
    </p>
  ) : null

/** A run that stopped by itself: why, what stays, and the ways on. */
export function StoppedPane({ row, aside, onStarted, onLetBe }: { row: HeadsUpRow; aside: boolean; onStarted: (words: string) => void; onLetBe: (on: boolean) => void }): ReactElement {
  const { facts } = useRunFacts(row.deptId), planned = facts?.planned !== false
  const [over, setOver] = useState<ProjectSnapshot | null>(null)
  const whose = useWhose()
  const { pass, gate } = useGate()
  const { busy, refused, press } = usePress()
  const name = row.deptName || 'The project', missed = unanswered(row) !== undefined, asked = askedBefore(row)

  const start = (which: string, act: (id: string) => Promise<unknown>, said: string): void =>
    press(
      which,
      async () => {
        if (!(await pass())) return
        await act(row.taskId)
        onStarted(said)
      },
      which === 'on' ? (err) => actionRefusal('continue', err) : errorWords,
    )
  return (
    <>
      <p className="k-row k-t12 at-from">
        <Mark state="stop" size={14} />
        {whose(row)}, {day(row.at)} {clock(row.at)}
      </p>
      <h2 className="at-h">{asked ? 'The app was closed before you answered' : whyStopped(row)}.</h2>
      <p className="k-t14 k-f2 k-wrap">
        {facts && facts.total > 0 ? `${facts.built} of ${facts.total} workflows are built and safe. ` : planned ? 'What was built is safe. ' : 'The plan was not finished. '}
        {missed ? 'No answer counts as a no, so the whole project was stopped. You can start it over.' : asked ? 'As soon as it goes on, it asks you again.' : row.retry ? (planned ? 'It can go on from there.' : 'It can be made again, from your request and what you have answered.') : 'It is a step of a larger project, which starts it again itself.'}
      </p>
      <dl className="k-t13 at-what">
        <dt className="k-m">You asked for</dt>
        <dd>{row.title}</dd>
        {row.asked && (
          <>
            <dt className="k-m">It had asked</dt>
            <dd>{questionBody(row.asked)}</dd>
          </>
        )}
        {row.outcome && !knownStop(row) && (
          <>
            <dt className="k-m">What it said</dt>
            <dd>{row.outcome}</dd>
          </>
        )}
      </dl>
      <Refused text={refused} />
      <div className="k-row at-acts">
        {row.retry && (
          <Button look="primary" icon="play" disabled={busy !== ''} onClick={() => start('on', continueTask, asked ? `${name} goes on and asks you again.` : planned ? `${name} goes on from where it stopped.` : `${name} plans again.`)}>
            {busy === 'on' ? 'Starting…' : planned ? 'Continue from where it stopped' : 'Plan again'}
          </Button>
        )}
        {missed && row.projectId && (
          <Button look="primary" icon="redo" disabled={busy !== ''} onClick={() => press('over', async () => setOver(await fetchProjectSnapshot(row.projectId!)), () => 'The project could not be read. Try again.')}>
            Start over
          </Button>
        )}
        <LinkButton to={routeOfRef({ projectId: row.projectId, deptId: row.deptId })}>Open it</LinkButton>
        {row.retry && (
          <Button look="ghost" disabled={busy !== ''} title="A new run of the same request. It takes nothing over." onClick={() => start('fresh', retryTask, `${name} started again, from the beginning.`)}>
            {busy === 'fresh' ? 'Starting…' : 'Start over'}
          </Button>
        )}
        <span className="k-gr" />
        <Button look="ghost" onClick={() => onLetBe(!aside)}>
          {aside ? 'Put it back' : 'Let it be'}
        </Button>
      </div>
      {gate}
      {over && <ProjectOver snapshot={over} onClose={() => setOver(null)} />}
    </>
  )
}

/** A run that has shown no sign of work for a while. */
export function QuietPane({ row, elapsedMs }: { row: HeadsUpRow; elapsedMs: number }): ReactElement {
  const whose = useWhose()
  return (
    <>
      <p className="k-row k-t12 at-from">
        <Mark state="wait" size={14} />
        {whose(row, true)}
      </p>
      <h2 className="at-h">It has gone quiet.</h2>
      <p className="k-t14 k-f2 k-wrap">There was no sign of work for {howLong(row.sinceS + elapsedMs / 1000)}. A long step can look like this. Open it to see what it does, or to stop it.</p>
      <dl className="k-t13 at-what">
        <dt className="k-m">You asked for</dt>
        <dd>{row.title}</dd>
      </dl>
      <div className="k-row at-acts">
        <LinkButton look="primary" to={routeOfRef({ projectId: row.projectId, deptId: row.deptId })}>
          Open it
        </LinkButton>
      </div>
    </>
  )
}

/** A limit of yours or of your plan that is near, or that holds new runs back. */
export function LimitPane({ news, onGoOn }: { news: LimitNews; onGoOn: () => void }): ReactElement {
  const { busy, refused, press } = usePress()
  return (
    <>
      <h2 className="at-h">{news.head}</h2>
      <p className="k-t14 k-f2 k-wrap">{news.line}</p>
      <Refused text={refused} />
      <div className="k-row at-acts">
        {news.plan && (
          <Button
            look="primary"
            icon="play"
            disabled={busy !== ''}
            onClick={() =>
              press(
                'on',
                async () => {
                  await continueGuard()
                  onGoOn()
                },
                errorWords,
              )
            }
          >
            Let them go on
          </Button>
        )}
        <LinkButton to="/settings?group=usage">Open the limits</LinkButton>
      </div>
    </>
  )
}
