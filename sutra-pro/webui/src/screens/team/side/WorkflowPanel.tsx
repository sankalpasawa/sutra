import { Fragment, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFlow } from '../../../api/runPanels'
import type { FlowAsk, FlowDetail, UsedSkill, UsedTemplate } from '../../../api/runPanels'
import { Button, LinkButton } from '../../../components/ui/Button'
import { Face } from '../../../components/ui/Face'
import { Fold } from '../../../components/ui/Fold'
import { Icon } from '../../../components/ui/Icon'
import { Mark } from '../../../components/ui/Mark'
import { SidePanel } from '../../../components/ui/Page'
import { Failed, Nothing } from '../../../components/ui/States'
import { KeyValue, Wf } from '../../../components/ui/lists'
import { isJob } from '../../../lib/faces'
import { libraryRoute, rawRoute } from '../../../lib/routes'
import { STANDING, skillTitle } from '../../library/words'
import { useRun } from '../RunContext'
import { unanswered } from '../files/QuestionsOpen'
import { through } from '../map/nest'
import type { Nest, NestNode } from '../map/nest'
import { atIt } from '../run/hands'
import { CheckRow, Coming, Diamond, FlowLine, Foot, Group, Line, NotRead, Part } from './parts'
import { useRead } from './useRead'
import { doesOf, dollars, nameOf, runsOn, sentence, several, stampOf, standsNow } from './words'

/** The workflow that `of` names: itself, or the one that speaks for a circle of several. */
export function flowOf(nest: Nest, of: string): NestNode | null {
  const n = nest.byId.get(of)
  if (!n) return null
  return n.kind === 'flow' ? n : n.flow ? (nest.byId.get(n.flow.id) ?? null) : null
}

/** One workflow in detail: how it stands, what it has to meet, what goes in and out, how it is made, and what it asked. */
export function WorkflowPanel({ onClose, onAsk }: { onClose: () => void; onAsk: (draft: string) => void }): ReactElement {
  const { nest, mapError, view, reload } = useRun()
  const n = nest && flowOf(nest, view.of)
  if (n && nest) return <Flow key={n.id} n={n} nest={nest} onClose={onClose} onAsk={onAsk} />
  return (
    <SidePanel label="A workflow" title="Workflow" onClose={onClose}>
      {nest ? (
        <Nothing title="This run has no such workflow." text="The plan may have changed since the link was made." />
      ) : mapError ? (
        <Failed title="The plan could not be read" text={mapError} onRetry={reload} />
      ) : (
        <Coming label="Loading the workflow" />
      )}
    </SidePanel>
  )
}

const base = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const waitsFor = (n: NestNode, nest: Nest): NestNode[] => (n.flow?.reads ?? []).map((id) => nest.byId.get(id)).filter((x): x is NestNode => x !== undefined && x.state !== 'done' && x.state !== 'off')

function Flow({ n, nest, onClose, onAsk }: { n: NestNode; nest: Nest; onClose: () => void; onAsk: (draft: string) => void }): ReactElement {
  const { deptId, run, state, hands, archived, go } = useRun()
  const { read, again } = useRead(() => fetchFlow(deptId, n.id, run), `${n.id}|${n.state}|${stampOf(state)}`)
  const detail = read.status === 'ready' ? read.data : null
  const hand = hands.get(n.id)
  const busy = atIt(hands, n.id)
  const { made, from, readers } = through(nest, n)
  const finished = n.state === 'done' || n.state === 'off'
  const plans = finished || n.state === 'bad' ? [] : (n.flow?.plans ?? []).filter((p) => !made.some((f) => f.path === p))
  const open = (to: NestNode): void => go({ side: 'workflow', of: to.id })
  const others = n.parent?.kind === 'versions' ? n.parent.kids.filter((k) => k !== n) : []
  const checks = detail?.checks ?? []
  const known = checks.length > 0 ? { passed: checks.filter((c) => c.met === true).length, all: checks.length } : { passed: n.flow?.checks.passed ?? 0, all: n.flow?.checks.run ?? 0 }
  const wrong = checks.filter((c) => c.met === false)
  const now = standsNow(n, hand, waitsFor(n, nest), Date.now() / 1000, busy, wrong.length > 0 || (checks.length > 0 && checks.every((c) => c.met)) ? wrong.length : undefined)
  const rest = checks.filter((c) => !wrong.includes(c))
  const does = n.flow ? doesOf(n.flow) : ''
  const why = detail?.purpose || n.flow?.purpose || ''

  return (
    <SidePanel
      label={`${n.tag} ${n.name}`}
      sign={hand && n.state !== 'off' ? <Face kind="builder" size={26} no={hand.builder} state={busy ? 'work' : n.state === 'ask' ? 'wait' : 'idle'} /> : <Mark state={n.state} />}
      title={<Wf tag={n.tag} name={n.name} />}
      onClose={onClose}
      foot={
        <Foot>
          <LinkButton look="ghost" icon="code" to={rawRoute({ team: deptId, run: run ?? state.runId, fn: n.id })}>
            Every word of it
          </LinkButton>
          <Button icon="msg" disabled={archived || run !== undefined} onClick={() => onAsk(`About ${n.tag} ${n.name}: `)}>
            Ask about it
          </Button>
        </Foot>
      }
    >
      <p className="k-t14 k-f2 k-wrap">
        {does}{' '}
        {hand && now.startsWith('Builder ') ? (
          <>
            <button type="button" className="k-lk blue" onClick={() => go({ side: 'agent', of: n.id })}>
              Builder {hand.builder}
            </button>
            {now.slice(`Builder ${hand.builder}`.length)}
          </>
        ) : (
          now
        )}
      </p>

      {read.status === 'failed' && <NotRead what="Its checks" onRetry={again} />}
      {read.status === 'loading' && <Coming label="Loading its checks" />}
      {wrong.length > 0 && (
        <Part title="What went wrong" end={<span className="k-num k-t12 k-m">{`${wrong.length} of ${known.all}`}</span>}>
          <ul className="rs-faults">
            {wrong.map((c) => (
              <li key={c.text} className="k-cd">
                <CheckRow as="div" check={c} />
              </li>
            ))}
          </ul>
        </Part>
      )}
      {known.all > 0 && (
        <Part title="It is done when" end={<span className="k-num k-t12 k-m">{`${known.passed} of ${known.all}`}</span>}>
          {rest.length > 0 ? (
            <ul>
              {rest.map((c) => (
                <CheckRow key={c.text} check={c} />
              ))}
            </ul>
          ) : (
            read.status === 'ready' &&
            wrong.length === 0 && <p className="k-t13 k-m">{`${several(known.passed, 'check')} passed. The record does not name them.`}</p>
          )}
        </Part>
      )}

      {(made.length > 0 || plans.length > 0 || from.length > 0 || readers.length > 0) && (
        <Part
          title="Its files"
          end={
            <button type="button" className="k-lk blue" onClick={() => go({ tab: 'map', at: n.id, through: true })}>
              See it on the map
            </button>
          }
        >
          <Group name="Makes">
            {made.map((f) => {
              const lines = detail?.lines[f.path]
              return <Line key={f.path} sign={<Diamond made={finished} />} words={base(f.path)} title={f.path} end={lines === undefined ? undefined : several(lines, 'line')} onOpen={() => go({ tab: 'files', file: f.path })} />
            })}
          </Group>
          <Group name="Will make">
            {plans.map((p) => (
              <Line key={p} sign={<Diamond />} words={base(p)} title={p} />
            ))}
          </Group>
          <Group name="Made from">
            {from.map(({ path, by }) => (
              <Line
                key={`${by.id} ${path}`}
                sign={<Diamond made={by.state === 'done' || by.state === 'off'} />}
                words={path ? base(path) : <Wf tag={by.tag} name={by.name} />}
                title={path || `${by.tag} ${by.name}`}
                end={path ? <Wf tag={by.tag} name={by.name} /> : 'which file is not recorded'}
                onOpen={() => (path ? go({ tab: 'files', file: path }) : open(by))}
              />
            ))}
          </Group>
          <Group name="Read by">
            {readers.map((r) => (
              <FlowLine key={r.node.id} n={r.node} onOpen={() => open(r.node)} />
            ))}
          </Group>
        </Part>
      )}

      {why && (
        <Part title="Why it was needed">
          <p className="k-t14 k-f2 k-wrap">{sentence(why)}</p>
        </Part>
      )}
      <Made detail={detail} cost={hand?.usd} going={busy} said={does} />
      {detail && detail.asked.length > 0 && <Asked rows={detail.asked} me={n.id} nest={nest} onOpen={open} />}
      {others.length > 0 && (
        <Part title="Its other versions">
          <ul>
            {others.map((k) => (
              <FlowLine key={k.id} n={k} end={k.state === 'off' ? 'replaced' : undefined} onOpen={() => open(k)} />
            ))}
          </ul>
        </Part>
      )}
    </SidePanel>
  )
}

const DID: Readonly<Record<string, string>> = { reused: 'used as it was', extended: 'made to fit', created: 'made for this', generic: 'the general one', own: 'Made for this workflow' }
const HowTemplate = ({ t }: { t: UsedTemplate }): ReactElement => (
  <>
    {t.action === 'own' ? DID.own : t.name ? t.action ? <a href={`#${libraryRoute({ tab: 'templates', entry: t.version === null ? t.name : `${t.name}@${t.version}` })}`}>{t.name}</a> : t.name : 'None'}
    {t.name && DID[t.action] && `, ${DID[t.action]}`}
    {t.reason && <span className="k-t13 k-m rs-note">{t.reason}</span>}
    {t.files.map((f) => (
      <span key={f.path} className="k-t13 k-m rs-note" title={[f.path, ...f.checks].join('\n')}>
        {base(f.path)}
        {f.checks.length > 0 && `: ${[...f.checks.slice(0, 2), ...(f.checks.length > 2 ? [`${f.checks.length - 2} more`] : [])].join('; ')}`}
      </span>
    ))}
  </>
)

/** A skill of the library leads there, with how it stood when the workflow had it. */
const Skills = ({ skills }: { skills: readonly UsedSkill[] }): ReactElement => (
  <>
    {skills.map((s, i) => (
      <Fragment key={s.name}>
        {i > 0 && ', '}
        {s.version === null ? s.name : <a href={`#${libraryRoute({ tab: 'skills', entry: s.name })}`}>{skillTitle(s.name)}</a>}
        {s.standing in STANDING && ` (${STANDING[s.standing as keyof typeof STANDING].word})`}
      </Fragment>
    ))}
  </>
)

function Made({ detail, cost, going, said }: { detail: FlowDetail | null; cost: number | undefined; going: boolean; said: string }): ReactElement | null {
  const how = detail?.how
  const on = runsOn(how?.model, how?.effort)
  // the panel begins with the way when nothing else says what the workflow does
  const way = detail && sentence(detail.method) !== said ? detail.method : ''
  if (!on && !how?.template && !how?.skills.length && !cost && !way) return null
  return (
    <Part title="How it is made">
      <KeyValue
        width={84}
        rows={[
          on !== '' && ['Runs on', on],
          how?.template != null && ['Template', <HowTemplate key="t" t={how.template} />] as const,
          !!how?.skills.length && [how.skills.length === 1 ? 'Skill' : 'Skills', <Skills key="s" skills={how.skills} />] as const,
          cost ? ['Cost', `${dollars(cost)}${going ? ' so far' : ''}`] : null,
          how?.reason ? ['Why so', how.reason] : null,
          way ? ['The way', way] : null,
        ]}
      />
    </Part>
  )
}

/** What this workflow asked others and what others asked it, folded away. */
function Asked({ rows, me, nest, onOpen }: { rows: readonly FlowAsk[]; me: string; nest: Nest; onOpen: (n: NestNode) => void }): ReactElement {
  const { hands } = useRun()
  const [open, setOpen] = useState(false)
  const mine = (id: string): boolean => id.split('.')[0] === me || id === me
  const other = (id: string): ReactElement => {
    const n = nest.byId.get(id)
    return n ? (
      <button type="button" className="k-lk" onClick={() => onOpen(n)}>
        <Wf tag={n.tag} name={n.name} />
      </button>
    ) : (
      <>{isJob(id) ? `the ${nameOf(id, hands)}` : nameOf(id, hands) || 'the team'}</>
    )
  }
  return (
    <section>
      <button type="button" className="rs-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="right" size={14} />
        <span className="k-gr">What it asked, and told</span>
        <span className="k-num k-t12 k-m">{rows.length}</span>
      </button>
      <Fold open={open}>
        <ul className="rs-asked">
          {rows.map((r) => (
            <li key={r.id}>
              <span className="k-t13 k-m">{mine(r.askedBy) ? <>It asked {other(r.to)}</> : <>{other(r.askedBy)} asked it</>}</span>
              <span className="k-wrap">{r.question}</span>
              <span className="k-f2 k-wrap">{r.answer || unanswered(r.status)}</span>
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  )
}
