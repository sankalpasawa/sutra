import { useEffect, useRef, useState } from 'react'
import type { MutableRefObject, ReactElement, ReactNode, Ref } from 'react'
import { Button } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import { Mark } from '../../../components/ui/Mark'
import type { Hand } from '../run/hands'
import { doesOf, standsNow } from '../side/words'
import { capital, several } from '../../../lib/words'
import { Diamond } from './MarksKey'
import { isMade } from './nest'
import type { NestNode, Through } from './nest'
import { count, filesLine, fullName, noteOf, teamsIn } from './words'

/** Rows that stand open; the others come with "and 14 more". */
const ROWS = 8

/** The frame of a card at the right of the circles. In a narrow window it is one line at the foot of them, and unfolds; with `unfolded` it begins that way. */
export function Card({ label, sign, title, sub, folded, unfolded = false, at, children }: { label: string; sign: ReactNode; title: ReactNode; sub: string; folded: boolean; unfolded?: boolean; at?: Ref<HTMLElement>; children?: ReactNode }): ReactElement {
  const [open, setOpen] = useState(unfolded)
  useEffect(() => setOpen(unfolded), [label, folded, unfolded])
  const head = (
    <>
      {sign}
      <span className="k-gr">
        <b tabIndex={folded ? undefined : -1}>{title}</b>
        {sub && <span className="s">{sub}</span>}
      </span>
    </>
  )
  return (
    <section ref={at} className={`rm-card${folded ? ' folded' : ''}`} aria-label={label}>
      {folded ? (
        <button type="button" className="rm-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {head}
          <Icon name={open ? 'down' : 'up'} size={14} />
        </button>
      ) : (
        <div className="rm-head">{head}</div>
      )}
      {(!folded || open) && children}
    </section>
  )
}

/** A line at the foot of a card that leads on. */
export const Foot = ({ icon, children, onClick, at }: { icon: ReactNode; children: ReactNode; onClick: (byKey: boolean) => void; at?: Ref<HTMLButtonElement> }): ReactElement => (
  <button ref={at} type="button" className="rm-foot" onClick={(e) => onClick(e.detail === 0)}>
    {icon}
    <span className="k-gr k-ell">{children}</span>
    <Icon name="right" size={14} />
  </button>
)

export interface RunCardProps {
  node: NestNode
  through: Through
  /** How many files the whole run, or a team, made: the numbers of the Files tab. */
  made: ReadonlyMap<string, number>
  hands: ReadonlyMap<string, Hand>
  /** Nothing goes on by itself any more: it is finished, was stopped or broke off. */
  over: boolean
  /** The run is over: its files are not "so far". */
  ended: boolean
  folded: boolean
  now: number
  /** The button that opens the files, so that the focus can come back to it. */
  filesAt: Ref<HTMLButtonElement>
  /** The next step was made with the keys, from within the card: the focus goes along. */
  along: MutableRefObject<boolean>
  onStep: (id: string, byKey: boolean) => void
  onLight: (id: string) => void
  onFiles: (byKey: boolean) => void
  onAll: (flow: string) => void
  onAnswer: () => void
}

/** What is in the circle you stand in, one row for each; or, in a single workflow, how it stands and where to read all about it. */
export function RunCard({ node, through, made, hands, over, ended, folded, now, filesAt, along, onStep, onLight, onFiles, onAll, onAnswer }: RunCardProps): ReactElement {
  const [all, setAll] = useState(false)
  useEffect(() => setAll(false), [node.id])
  const card = useRef<HTMLElement>(null), was = useRef(node.id)
  useEffect(() => {
    // to the row that you come out of, else to the title
    if (along.current) (card.current?.querySelector<HTMLElement>(`[data-id="${was.current}"]`) ?? card.current?.querySelector<HTMLElement>('button.rm-head, .rm-head b'))?.focus({ preventScroll: true })
    along.current = false
    was.current = node.id
  }, [node.id, along])
  const whole = node.kind === 'run', line = filesLine(node, through, ended, made), flow = node.flow
  const files = line && (
    <Foot at={filesAt} icon={<Diamond />} onClick={onFiles}>
      {line}
    </Foot>
  )
  const title = (
    <>
      {node.tag && <span className="t">{node.tag} </span>}
      {node.name}
    </>
  )
  if (node.kids.length === 0) {
    if (whole) return <Card at={card} label={node.name} folded={folded} sign={<Sign icon="box" />} title={title} sub={over ? 'It ended before a workflow was planned.' : 'No workflow yet'} />
    const waits = (flow?.reads ?? []).map((id) => through.from.find((f) => f.by.id === id)?.by).filter((n): n is NestNode => n !== undefined && !isMade(n))
    return (
      <Card at={card} label={fullName(node)} folded={folded} title={title} sub={!flow && node.says !== undefined ? `${capital(node.says)}.` : standsNow(node, flow ? hands.get(flow.id) : undefined, waits, now)} sign={<span className="k-avx"><Mark state={node.state} /></span>}>
        {flow && doesOf(flow) && <p className="rm-for">{doesOf(flow)}</p>}
        {node.state === 'ask' && (
          <Button small onClick={onAnswer}>
            Answer
          </Button>
        )}
        <div className="rm-feet">
          {files}
          {flow && (
            <Foot icon={<Icon name="list" size={12} />} onClick={() => onAll(flow.id)}>
              Everything about it
            </Foot>
          )}
        </div>
      </Card>
    )
  }
  const versions = node.kind === 'versions', rows = all ? node.kids : node.kids.slice(0, node.kids.length <= ROWS + 1 ? ROWS + 1 : ROWS), left = node.kids.length - rows.length
  const teams = teamsIn(node)
  const sub = teams ? several(teams, 'team') : whole ? several(node.kids.length, 'part') : versions ? several(node.kids.length, 'version') : `${count(node.done)} of ${count(node.total)} built`
  return (
    <Card at={card} label={`${fullName(node)}, part by part`} folded={folded} sign={<Sign icon={teams ? 'users' : whole ? 'box' : 'nest'} />} title={title} sub={sub}>
      <ul className="rm-rows" onPointerLeave={() => onLight('')}>
        {rows.map((k) => (
          <li key={k.id}>
            <button type="button" className="rm-row" data-id={k.id} onClick={(e) => onStep(k.id, e.detail === 0)} onPointerEnter={() => onLight(k.id)} onFocus={() => onLight(k.id)} onBlur={() => onLight('')}>
              <Mark state={k.state} />
              <span className="k-gr k-ell" title={fullName(k)}>
                {k.tag && <span className="k-wt">{k.tag} </span>}
                {k.name}
              </span>
              <span title={noteOf(k, hands)} data-long={noteOf(k, hands).length > 14 || undefined} className={`e ${(k.kids.length === 0 || k.kind === 'team' || k.kind === 'versions') && (k.state === 'ask' || k.state === 'bad') ? `is-${k.state}` : ''}`}>{noteOf(k, hands)}</span>
            </button>
          </li>
        ))}
        {left > 0 && (
          <li>
            <button type="button" className="rm-row more" onClick={() => setAll(true)}>
              and {left} more
            </button>
          </li>
        )}
      </ul>
      {(files || (versions && flow)) && (
        <div className="rm-feet">
          {files}
          {versions && flow && (
            <Foot icon={<Icon name="list" size={12} />} onClick={() => onAll(flow.id)}>
              Everything about {node.tag}
            </Foot>
          )}
        </div>
      )}
    </Card>
  )
}

const Sign = ({ icon }: { icon: 'box' | 'nest' | 'users' }): ReactElement => (
  <span className="k-avx" aria-hidden="true">
    <Icon name={icon} size={14} />
  </span>
)
