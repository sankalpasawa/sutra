import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { ApiError } from '../../api/client'
import { fetchNode, quietNodeView } from '../../api/node'
import type { AtomView, NodeView } from '../../api/node'
import type { AgentKey } from '../../api/types'
import { LinkButton, IconButton } from '../../components/ui/Button'
import { Face } from '../../components/ui/Face'
import { KeyValue } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { SidePanel } from '../../components/ui/Page'
import type { State } from '../../components/ui/Mark'
import { Failed, Nothing } from '../../components/ui/States'
import { createFeed } from '../../hooks/feed'
import { useTeamQuiet } from '../../hooks/useTeamQuiet'
import { JOB } from '../../lib/faces'
import { rawRoute, teamRoute } from '../../lib/routes'
import { Coming, Foot, Part } from '../team/side/parts'
import { lastWords, plainLine, plainWords, readLine } from './recordWords'

const DONE: Record<AtomView['state'], State> = { open: 'live', closed: 'done', verify_failed: 'bad', refused: 'off', abandoned: 'stop' }
/** A team that stands in line has work, but nobody is at it yet. */
const IN_LINE = ['blocked', 'queued']
const said = (lines: readonly string[], words: (line: string) => string): string[] => [...new Set(lines.map(words))].filter(Boolean)
const Lines = ({ of }: { of: readonly string[] }): ReactElement => (
  <ul className="org-lines">
    {of.map((x, i) => (
      <li key={i} className="k-wrap">{x}</li>
    ))}
  </ul>
)

/** One of the five in a team: what they are for, what they go by, and every piece of work on their record. Back leads to the team. It is mounted anew for another
 *  one of them. */
export function AgentRecord({ team, name, job, onBack, onClose }: { team: string; name: string; job: AgentKey; onBack: () => void; onClose: () => void }): ReactElement {
  const [record] = useState(() => createFeed<NodeView>({ read: async () => [await fetchNode(`${team}.${job}`)], events: ['node.updated', 'atom.updated', 'usage.recorded', 'task.updated'] }))
  const { status, rows, error } = record.use(), read = rows[0] ?? null
  const quiet = useTeamQuiet(read?.status === 'running' && read.deptId ? [read.deptId] : []), n = read && quietNodeView(read, quiet)
  const last = n ? lastWords(n.detail) : '', goal = n ? plainLine(n.goal) : '', reads = n ? said(n.context, plainLine) : [], never = n ? said(n.constraints, plainLine) : []
  return (
    <SidePanel
      label={`${JOB[job]} of ${name}`}
      sign={<IconButton icon="back" label={`Back to ${name}`} onClick={onBack} />}
      title={JOB[job]}
      onClose={onClose}
      foot={
        <Foot>
          <LinkButton look="ghost" icon="code" to={rawRoute({ team, fn: job })}>Every word of it</LinkButton>
          <LinkButton to={teamRoute(team, { agent: job })}>Open in the run</LinkButton>
        </Foot>
      }
    >
      <div className="k-row rs-who">
        <Face kind={job} size={56} state={n?.status === 'running' ? 'work' : n?.status === 'waiting_on_you' ? 'wait' : 'idle'} />
        <div className="k-gr">
          <p className="k-t14">In {name}</p>
          <p className="k-t13 k-m">{n?.statusWord ?? ''}</p>
        </div>
      </div>
      {status === 'loading' && <Coming label="Loading the record" />}
      {status === 'error' &&
        (error instanceof ApiError && error.status === 404 ? (
          <Nothing left title="It has no record yet" text="The record begins with the first run of the team." />
        ) : (
          <Failed left title="The record could not be read" error={error} onRetry={record.reload} />
        ))}
      {n && (
        <>
          {last && <p className="k-t14 k-f2 k-wrap">{last}</p>}
          {goal && <Say title="What it is for">{goal}</Say>}
          {n.liveTask?.title && !IN_LINE.includes(n.liveTask.status) && <Say title="Its work now">{n.liveTask.title}</Say>}
          {reads.length > 0 && <Part title="What it reads"><Lines of={reads} /></Part>}
          {never.length > 0 && <Part title="What it must never do"><Lines of={never} /></Part>}
          <Part title="What it did" end={n.atomsTotal > 0 && <span className="k-num k-t12 k-m">{n.atomsTotal}</span>}>
            {n.atoms.length === 0 ? <p className="k-t13 k-m">Nothing yet.</p> : (
              <ul className="org-did">
                {n.atoms.map((a) => (
                  <li key={a.id}><Did a={a} always={n.constraints} /></li>
                ))}
              </ul>
            )}
          </Part>
          <Part title="In all">
            <KeyValue width={84} rows={[n.handsTo.length > 0 && ['Hands to', n.handsTo.join(', ')], n.usage !== '' && ['Used', n.usage], n.stats !== '' && ['Work', n.stats]]} />
          </Part>
        </>
      )}
    </SidePanel>
  )
}
const Say = ({ title, children }: { title: string; children: ReactNode }): ReactElement => (
  <Part title={title}>
    <p className="k-t14 k-f2 k-wrap">{children}</p>
  </Part>
)

/** One piece of work: how it ended and what it was for; what it read and what came out stand folded under it, and what it must not do beside what holds `always`. */
function Did({ a, always }: { a: AtomView; always: readonly string[] }): ReactElement {
  const never = said(a.constraints.filter((c) => !always.includes(c)), plainLine), read = said(a.context, readLine), made = said(a.made, plainWords)
  return (
    <details>
      <summary>
        <Mark state={DONE[a.state] ?? 'next'} size={14} label={a.stateWord} />
        <span className="k-gr k-wrap">{plainLine(a.goal) || 'A piece of work'}</span>
      </summary>
      <KeyValue
        width={72}
        rows={[
          ['State', [a.stateWord, a.attempt > 1 && `attempt ${a.attempt}`].filter(Boolean).join(', ')],
          never.length > 0 && ['Never', <Lines key="c" of={never} />],
          read.length > 0 && ['Read', <Lines key="r" of={read} />],
          made.length > 0 && ['Made', <Lines key="m" of={made} />],
          a.module !== '' && ['Done by', a.module],
          a.reason !== '' && ['Because', plainWords(a.reason)],
          a.usage !== '' && ['Used', a.usage],
        ]}
      />
    </details>
  )
}
