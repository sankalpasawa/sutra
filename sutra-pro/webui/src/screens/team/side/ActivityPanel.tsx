import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { addMemoryLine, fetchMemory } from '../../../api/projectContext'
import { fetchDecisions } from '../../../api/runPanels'
import type { Decision } from '../../../api/runPanels'
import { Button } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import type { IconName } from '../../../components/ui/Icon'
import { Status } from '../../../components/ui/Mark'
import { SidePanel } from '../../../components/ui/Page'
import { Seg } from '../../../components/ui/controls'
import { Wf } from '../../../components/ui/lists'
import type { FaceKind } from '../../../lib/faces'
import { clock, howLong, runDay } from '../../../lib/when'
import { useRun } from '../RunContext'
import type { NestNode } from '../map/nest'
import { FlowName } from '../run/FlowName'
import { EventWords, toolIcon, useMinute } from '../run/Strip'
import { eventsOf, nth } from '../run/events'
import type { RunEvent } from '../run/events'
import { Coming, Did, NotRead } from './parts'
import { useRead } from '../../../hooks/useRead'
import { nameOf, stampOf } from './words'
import { capital, sentence } from '../../../lib/words'

const PAGE = 100
const SIGN: Readonly<Record<FaceKind, IconName>> = { identity: 'msg', adaptation: 'tree', priority: 'coin', coordination: 'users', audit: 'shield', builder: 'check' }
const signOf = (e: RunEvent): IconName => e.sign ?? (e.who === '' ? 'user' : SIGN[e.who])

/** Everything that happened in the run, or only what the team decided by itself. */
export function ActivityPanel({ onClose, onAsk }: { onClose: () => void; onAsk: (draft: string) => void }): ReactElement {
  const { deptId, run, state, view, go } = useRun()
  const { read, again } = useRead(() => fetchDecisions(deptId, run), stampOf(state))
  const n = read.status === 'ready' ? read.data.length : 0
  return (
    <SidePanel label="All activity" sign={<Icon name="pulse" size={16} />} title="All activity" onClose={onClose}>
      <div>
        <Seg
          small
          label="What to show"
          value={view.side === 'decisions' ? 'decisions' : 'activity'}
          options={[
            { value: 'activity', label: 'Everything' },
            { value: 'decisions', label: n > 0 ? `Decisions ${n}` : 'Decisions' },
          ]}
          onChange={(side: 'activity' | 'decisions') => go({ side, of: '' })}
        />
      </div>
      {view.side !== 'decisions' ? (
        <Everything />
      ) : read.status === 'loading' ? (
        <Coming label="Loading the decisions" />
      ) : read.status === 'failed' ? (
        <NotRead what="The decisions" onRetry={again} />
      ) : (
        <Decisions rows={[...read.data].reverse()} onAsk={onAsk} />
      )}
    </SidePanel>
  )
}

export function Everything(): ReactElement {
  const run = useRun()
  const { state, chat, nest, hands, dept, go } = run
  const [shown, setShown] = useState(PAGE)
  const [talk, setTalk] = useState(false)
  const all = useMemo(() => run.events ?? eventsOf({ state, chat, nest, hands, dept }), [run.events, state, chat, nest, hands, dept])
  const events = talk ? all : all.filter((e) => !e.talk)
  const open = (n: NestNode): void => go({ side: 'workflow', of: n.id })
  const busy = state.status === 'running' ? state.live : []
  const now = useMinute(busy.length > 0)
  if (all.length === 0 && busy.length === 0) return <p className="k-t13 k-m">Nothing has happened yet.</p>
  return (
    <div>
      {all.some((e) => e.talk) && (
        <p className="k-t13 k-m rs-talk">
          {`${talk ? 'With' : 'Without'} what the agents told each other. `}
          <button type="button" className="k-lk blue" onClick={() => setTalk(!talk)}>
            {talk ? 'Leave it out' : `Show all ${all.length}`}
          </button>
        </p>
      )}
      <ul>
        {busy.map((l) => {
          const n = nest?.byId.get(l.key)
          const who = nameOf(l.key, hands), before = hands.get(l.key)?.calls ?? 0
          const note = [n ? who : '', before ? `${nth(before + 1)} try` : '', `for ${howLong(now - l.since)}`].filter(Boolean).join(', ')
          return (
            <Did key={l.key} at="" icon={l.tool ? toolIcon(l.tool) : 'clock'} note={note}>
              {n ? (
                <button type="button" className="k-lk" onClick={() => open(n)}>
                  <FlowName n={n} />
                </button>
              ) : (
                `The ${who || 'team'}`
              )}
              {`: ${l.tool ? l.tool[0]!.toLowerCase() + l.tool.slice(1) : 'thinking'}`}
            </Did>
          )
        })}
        {events.slice(0, shown).map((e, i) => {
          const d = runDay(e.at)
          return [
            d !== (i === 0 ? 'today' : runDay(events[i - 1]!.at)) && (
              <li key={`d${e.key}`} className="k-t12 k-m rs-day">
                {capital(d)}
              </li>
            ),
            <Did key={e.key} at={clock(e.at)} icon={signOf(e)} note={e.note}>
              <EventWords e={e.flow && e.after === '.' ? { ...e, after: '' } : e} onOpen={open} />
              {e.see && (
                <button type="button" className="k-lk" onClick={() => go({ tab: e.see!.tab })}>
                  {e.see.label}
                </button>
              )}
            </Did>,
          ]
        })}
      </ul>
      {events.length > shown && (
        <Button look="ghost" small onClick={() => setShown(shown + PAGE)}>
          Show what came before
        </Button>
      )}
    </div>
  )
}

/** The line that "Keep it" writes into what the team remembers. */
export const memoryLine = (d: Decision): string => [sentence(d.about), sentence(d.text)].filter(Boolean).join(' ')

export function Decisions({ rows, onAsk }: { rows: readonly Decision[]; onAsk: (draft: string) => void }): ReactElement {
  const { deptId, run, archived, nest, go } = useRun()
  const memory = useRead(() => fetchMemory(deptId), 'memory')
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState('')
  const [wrong, setWrong] = useState('')
  const known = new Set(memory.read.status === 'ready' ? memory.read.data.entries.map((e) => e.text) : [])

  async function keep(d: Decision): Promise<void> {
    setBusy(d.id)
    setWrong('')
    try {
      await addMemoryLine(deptId, memoryLine(d))
      setKept((was) => new Set(was).add(d.id))
    } catch {
      setWrong(d.id)
    } finally {
      setBusy('')
    }
  }

  if (rows.length === 0) return <p className="k-t13 k-m">The team decided nothing by itself in this run. What it is not sure of, it asks you.</p>
  return (
    <div>
      <p className="k-t13 k-m">The team decided these without asking. Keep one, and it holds for every later request too.</p>
      <ul className="rs-cards">
        {rows.map((d) => {
          const n = nest?.byId.get(d.workflow)
          return (
            <li key={d.id}>
              <p className="k-t14 k-wrap">{sentence(d.text)}</p>
              {d.about && <p className="k-t13 k-m k-wrap">{d.kind === 'fact' ? `Nobody had said: ${sentence(d.about)}` : `The question was: ${d.about}`}</p>}
              {n && (
                <button type="button" className="k-lk k-t13" onClick={() => go({ side: 'workflow', of: n.id })}>
                  <Wf tag={n.tag} name={n.name} />
                </button>
              )}
              {kept.has(d.id) || known.has(memoryLine(d)) ? (
                <Status state="done" size={14} className="k-t13 k-m">
                  You kept it
                </Status>
              ) : (
                !archived &&
                run === undefined && (
                  <div className="k-row rs-acts">
                    <Button small disabled={busy !== ''} onClick={() => void keep(d)}>
                      Keep it
                    </Button>
                    <Button small look="ghost" onClick={() => onAsk(`The team decided: ${sentence(d.text)} Change it to: `)}>
                      Change it
                    </Button>
                  </div>
                )
              )}
              {wrong === d.id && (
                <p className="k-t13 k-bad" role="alert">
                  That could not be kept. Try again.
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
