import { useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { motion } from 'framer-motion'
import { fetchAgentCounters } from '../../../api/agentCounters'
import type { AgentCounters } from '../../../api/agentCounters'
import { fetchActivity } from '../../../api/agentStory'
import type { LogMark, LogRow } from '../../../api/agentStory'
import { fetchTeamAgents } from '../../../api/chat'
import { fetchCalls } from '../../../api/rawchat'
import type { TeamAgent } from '../../../api/chat'
import type { AgentKey } from '../../../api/types'
import { AgentSession } from '../../../components/session/AgentSession'
import { Button, IconButton, LinkButton } from '../../../components/ui/Button'
import { ClampText } from '../../../components/ui/ClampText'
import { Face } from '../../../components/ui/Face'
import type { IconName } from '../../../components/ui/Icon'
import { SidePanel } from '../../../components/ui/Page'
import { KeyValue, Wf } from '../../../components/ui/lists'
import { addressed, plainMessage, receiver } from '../../../lib/addressed'
import type { FlowNames } from '../../../lib/addressed'
import { faceOf, isJob } from '../../../lib/faces'
import { rawRoute } from '../../../lib/routes'
import { money } from '../../../lib/money'
import { clock, lasting, runWhen } from '../../../lib/when'
import { useEnter } from '../../../motion/transitions'
import { useRun } from '../RunContext'
import type { Run } from '../RunContext'
import { toolIcon } from '../run/Strip'
import { Coming, Did, Foot, Group, Line, NotRead, Part } from './parts'
import { useRead } from '../../../hooks/useRead'
import { awaits } from '../map/nest'
import type { NestNode } from '../map/nest'
import { nameOf, runsOn, stampOf } from './words'
import { capital, several } from '../../../lib/words'

const built = (n: NestNode | undefined): boolean => n !== undefined && (n.state === 'done' || awaits(n))

/** What each function is there for. */
const DOES: Readonly<Record<AgentKey, string>> = {
  identity: 'Makes sure that your request is clear, and speaks for the team',
  adaptation: 'Splits the work into workflows, and splits them again when that is better',
  priority: 'Keeps the work within the money you gave',
  coordination: 'Says who does what, and when',
  audit: 'Checks what was built against what you asked for',
}
const SIGN: Readonly<Record<LogMark, IconName>> = { check: 'check', question: 'msg', cross: 'alert', retry: 'redo', dot: 'note' }

/** Whom an address means: a function, a workflow's builder, or one of the names that older links have. */
export function agentOf(of: string, run: Pick<Run, 'state'>): string {
  if (isJob(of) || /^W-/.test(of)) return of
  const face = faceOf(of)
  if (face !== undefined && face !== 'builder') return face
  return run.state.live.find((l) => /^W-/.test(l.key))?.key ?? of
}

const count = (n: number | null, name: string): readonly [string, string] | null => (n === null ? null : [name, String(n)])
function counted(who: string, c: AgentCounters | null): ReadonlyArray<readonly [string, string] | null> {
  if (!c) return []
  if (who === 'identity') return [count(c.identity.charterItems, 'You asked for'), count(c.identity.questions, 'Questions'), count(c.identity.conflictsDecided, 'Settled')]
  if (who === 'adaptation') return [count(c.adaptation.workflowsPlanned, 'Workflows'), count(c.adaptation.fixesProposed, 'Repairs'), count(c.adaptation.assumptions, 'Assumed')]
  return who === 'audit' ? [count(c.audit.sentBack, 'Sent back')] : []
}

/** What stands under a row of the history: for a message whom it went to or came from, for anything else its reason. */
function noteOf(r: LogRow, who: string, flows: FlowNames): string {
  if (r.from === undefined) return r.why
  const to = addressed(r.what).to
  if (r.from === who) return to === 'you' ? 'To you' : to ? `To ${receiver(to, flows)}` : ''
  const from = r.from === 'user' ? 'you' : receiver(r.from, flows)
  return from ? `From ${from}` : ''
}

/** One of the team: what they do now, what they did, and this run's numbers. Their own terminal opens in the same column. */
export function AgentPanel({ onClose }: { onClose: () => void }): ReactElement {
  const run = useRun()
  const who = agentOf(run.view.of, run)
  return <Agent key={who} who={who} onClose={onClose} />
}

function Agent({ who, onClose }: { who: string; onClose: () => void }): ReactElement {
  const run = useRun()
  const { deptId, state, nest, hands, go } = run
  const [terminal, setTerminal] = useState(false)
  const wasTerminal = useRef(false)
  const enter = useEnter('right')
  const stamp = `${who}|${stampOf(state)}|${state.live.find((l) => l.key === who)?.tool ?? ''}`
  const did = useRead(() => fetchActivity(deptId, run.run ?? state.runId, who), stamp)
  const agents = useRead(() => fetchTeamAgents(deptId, run.run), stamp)
  const kept = useRead(() => fetchCalls({ dept: deptId, run: run.run ?? state.runId, fn: who, limit: 1 }), stamp)
  const counters = useRead(() => (isJob(who) ? fetchAgentCounters(deptId, run.run) : Promise.resolve(null)), stamp)

  const name = nameOf(who, hands) || 'Someone of the team'
  const hand = hands.get(who)
  const flow = nest?.byId.get(who) ?? null
  const live = state.status === 'running' ? state.live.find((l) => l.key === who) : undefined
  const agent: TeamAgent | undefined = agents.read.status === 'ready' && Array.isArray(agents.read.data) ? agents.read.data.find((a) => a.agent === who) : undefined
  const before = hand ? [...hands].filter(([id, h]) => h.builder === hand.builder && id !== who && built(nest?.byId.get(id))).map(([id]) => nest!.byId.get(id)!) : []
  const mine = state.calls.filter((c) => c.fn === who)
  const calls = agent?.usage?.calls ?? mine.length
  const usd = agent?.usage?.usd ?? mine.reduce((n, c) => n + c.usd, 0)
  const all = hand ? [...hands.values()].filter((h) => h.builder === hand.builder).reduce((n, h) => n + h.usd, 0) : 0
  const words = Math.round(((agent?.usage?.tokens_in ?? 0) * 0.75) / 1000) * 1000
  const kind = faceOf(who) ?? 'builder'
  const made = kept.read.status === 'ready' ? kept.read.data.fns.find((f) => f.fn === who) : undefined
  const lost = !live && made !== undefined && made.unkept >= made.calls // no word of it was kept, so there is no session to open

  const foot = (
    <Foot>
      <LinkButton look="ghost" icon="code" to={rawRoute({ team: deptId, run: run.run ?? state.runId, fn: who })}>
        Every word of it
      </LinkButton>
      {!lost && (
        <Button icon="term" autoFocus={wasTerminal.current} onClick={() => setTerminal(true)}>
          Open in a terminal
        </Button>
      )}
    </Foot>
  )

  const back = (): void => {
    wasTerminal.current = true
    setTerminal(false)
  }

  if (terminal)
    return (
      <motion.aside
        {...enter}
        className="k-side"
        aria-label={`${name}, terminal`}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented) return
          e.preventDefault()
          back()
        }}
      >
        <header>
          <IconButton icon="back" label={`Back to ${name}`} autoFocus onClick={back} />
          <span className="k-gr k-ell">{name}</span>
          <IconButton icon="x" label="Close" onClick={onClose} />
        </header>
        <AgentSession deptId={deptId} agent={who} runId={run.run} variant="panel" mode="terminal" agentState={agent?.state} />
      </motion.aside>
    )

  const rows = did.read.status === 'ready' ? did.read.data : []
  const flows = Object.fromEntries((run.map?.workflows ?? []).map((w) => [w.id, w.name]))
  return (
    <SidePanel label={name} title={name} onClose={onClose} foot={foot}>
      {isJob(who) && run.chooser}
      <div className="k-row rs-who">
        <Face kind={kind} size={56} move={live ? (kind === 'builder' ? 'type' : 'read') : undefined} state={live ? 'work' : flow?.state === 'ask' ? 'wait' : 'idle'} />
        <div className="k-gr">
          {flow ? (
            <p className="k-t14 k-wrap">
              {live ? 'At work on' : built(flow) ? 'Built' : 'Last at'}{' '}
              <button type="button" className="k-lk blue" onClick={() => go({ side: 'workflow', of: flow.id })}>
                <Wf tag={flow.tag} name={flow.name} />
              </button>
            </p>
          ) : (
            isJob(who) && <p className="k-t14 k-wrap">{DOES[who]}</p>
          )}
          <p className="k-t13 k-m">
            {live ? (hand || live.since ? `for ${lasting(Date.now() / 1000 - (hand?.from ?? live.since))}` : 'at work now') : hand?.to ? `until ${runWhen(hand.to)}` : 'Not at work now'}
          </p>
        </div>
      </div>

      <Part title="What it did">
        {did.read.status === 'loading' ? (
          <Coming label="Loading what it did" />
        ) : did.read.status === 'failed' ? (
          <NotRead what="What it did" onRetry={did.again} />
        ) : rows.length === 0 && !live ? (
          <p className="k-t13 k-m">Nothing yet in this run.</p>
        ) : (
          <ul>
            {live && (
              <Did at={clock(live.since)} icon={live.tool ? toolIcon(live.tool) : 'clock'} now>
                {live.tool || 'Thinking'}
              </Did>
            )}
            {rows.map((r) => (
              <Did key={r.id} at={r.t.slice(0, 5)} icon={r.mark === 'check' ? toolIcon(r.what, 'check') : SIGN[r.mark]} note={noteOf(r, who, flows)}>
                <ClampText lines={3} text={capital(plainMessage(r.from === undefined ? r.what : addressed(r.what).text, flows))} />
              </Did>
            ))}
          </ul>
        )}
      </Part>

      <Part title="This run">
        {agents.read.status === 'failed' && <NotRead what="Its numbers" onRetry={agents.again} />}
        <KeyValue
          width={96}
          rows={[
            agent !== undefined && runsOn(agent.effective?.model, agent.effective?.effort) !== '' && ['Runs on', runsOn(agent.effective.model, agent.effective.effort)],
            calls > 0 && ['Calls', calls.toLocaleString('en-US')],
            words > 0 && ['Words read', `about ${words.toLocaleString('en-US')}`],
            usd > 0 && ['Cost', all > usd ? `${money(usd)} for this, ${money(all)} in all` : money(usd)],
            ...counted(who, counters.read.status === 'ready' ? counters.read.data : null),
          ]}
        />
        {calls === 0 && agents.read.status === 'ready' && <p className="k-t13 k-m">It made no call yet.</p>}
      </Part>

      {before.length > 0 && (
        <Part title="Built before" end={<span className="k-num k-t12 k-m">{several(before.length, 'workflow')}</span>}>
          <Group most={5}>
            {[...before].reverse().map((n) => (
              <Line key={n.id} sign={null} words={<Wf tag={n.tag} name={n.name} />} end={runWhen(hands.get(n.id)?.to)} onOpen={() => go({ side: 'agent', of: n.id })} />
            ))}
          </Group>
        </Part>
      )}
    </SidePanel>
  )
}
