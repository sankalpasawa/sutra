import { useSyncExternalStore } from 'react'
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { Face, STILL_UP_TO } from '../../components/ui/Face'
import { Icon } from '../../components/ui/Icon'
import { Mark, SAYS } from '../../components/ui/Mark'
import { sayCircle } from './circle'
import { begun } from './picture'
import type { FilesAt, InName, RimName, SignAt } from './picture'
import type { Stage } from './stage'
import { lineOf } from './text'

const at = (x: number, y: number, more?: CSSProperties): CSSProperties => ({ transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) translate(-50%, -50%)`, ...more })

function Inside({ n }: { n: InName }): ReactElement {
  return (
    <div className="nest-in" style={at(n.x, n.y, { opacity: n.o })}>
      {n.sits > 0 && (
        <span className="nest-sits" style={{ height: n.sits + 6 }}>
          <Face kind="builder" size={n.sits} state="wait" no={n.no} />
        </span>
      )}
      {n.tagO > 0.02 && (
        <span className="t" style={{ height: 16 * n.tagO, opacity: n.tagO }}>
          {n.tag}
        </span>
      )}
      {n.lines.map((l, i) => (
        <b key={i} style={{ fontSize: n.size, lineHeight: `${lineOf(n.size)}px` }}>
          {l}
        </b>
      ))}
      {n.wordO > 0.02 && (
        <span className={`w ${n.tone && `is-${n.tone}`}`} style={{ height: 16 * n.wordO, opacity: n.wordO }}>
          {n.word}
        </span>
      )}
    </div>
  )
}

const Rim = ({ n, tip }: { n: RimName; tip?: boolean }): ReactElement => (
  <div className={`nest-rim${tip ? ' tip' : ''}`} style={at(n.x, n.y, { opacity: n.o })}>
    {n.done && <Mark state="done" size={12} />}
    <span>
      {n.tag && <span className="k-wt">{n.tag} </span>}
      {n.name}
    </span>
  </div>
)

const Sign = ({ s }: { s: SignAt }): ReactElement => (
  <span className="nest-sign" style={at(s.x, s.y, { opacity: s.o })}>
    <Mark state={s.kind} size={18} />
    {s.of.length > 1 && <i>{s.of.length}</i>}
  </span>
)

function Diamonds({ f, first, onOpen }: { f: FilesAt; first: boolean; onOpen: () => void }): ReactElement {
  const c = f.node.c
  return (
    <button
      type="button"
      className="nest-files"
      tabIndex={first ? 0 : -1}
      style={at(f.x, f.y, { opacity: f.o, width: f.reach * 2 })}
      aria-label={`${c.files === 1 ? '1 file' : `${c.files} files`} of ${[c.tag, c.name].filter(Boolean).join(' ')}: where they come from and who reads them`}
      onClick={(e) => e.detail === 0 && onOpen()}
    >
      {f.wordO > 0.02 && <span style={{ opacity: f.wordO / f.o, marginLeft: f.half * 2 + 9 }}>{f.word}</span>}
    </button>
  )
}

export interface WordsProps {
  stage: Stage
  /** Under the name of the whole, in the middle of its ring: how much there is. */
  count: string
  /** What was asked for; it fills the whole while there is nothing in it yet. */
  about?: string
  /** The circle that Tab lands on; the arrow keys go on from there. */
  held: string
  onFiles: (id: string) => void
  onStep: (id: string) => void
  onHold: (id: string) => void
}

/** The words of the picture, over the canvas: real text at every size, and a button for every circle of the level you stand in. A press with
 *  the pointer is worked out by the scene from the place of the pointer; the buttons are for the keys and for a screen reader. */
export function NestWords({ stage, count, about, held, onFiles, onStep, onHold }: WordsProps): ReactElement {
  const p = useSyncExternalStore(stage.subscribe, stage.now)
  const moving = p.faces.find((f) => f.size > STILL_UP_TO)?.id
  const face = (f: (typeof p.faces)[number]): ReactNode => (
    <span key={f.id} className={`nest-face${f.id === moving ? ' moves' : ''}`} style={at(f.x, f.y + (f.id === moving ? f.size * 0.0625 : 0), { opacity: f.o })}>
      <Face kind="builder" size={f.size} state="work" move={f.id === moving ? 'type' : undefined} no={f.no} />
    </span>
  )
  return (
    <div className="nest-words">
      <div aria-hidden="true">
        {p.inside.map((n) => (
          <Inside key={n.id} n={n} />
        ))}
        {p.heart && (
          <div className={`nest-heart${p.heart.alone ? ' alone' : ''}`} style={at(p.heart.x, p.heart.y, { opacity: p.heart.o })}>
            {p.heart.box && (
              <span className="box">
                <Icon name="box" size={p.heart.alone ? 20 : 18} />
              </span>
            )}
            {p.heart.lines.map((l, i) => (
              <b key={i}>{l}</b>
            ))}
            {p.heart.alone ? about && <p>{about}</p> : <small>{count}</small>}
          </div>
        )}
        {p.mid && (
          <div className="nest-heart" style={at(p.mid.x, p.mid.y, { opacity: p.mid.o })}>
            <b>{p.mid.of.c.name}</b>
            <small>{begun(p.mid.of.c)}</small>
          </div>
        )}
        {p.veil && <div className="nest-veil" />}
        {p.rims.map((n) => (
          <Rim key={n.low ? `${n.id} low` : n.id} n={n} />
        ))}
        {p.faces.map(face)}
        {p.signs.map((s, i) => (
          <Sign key={i} s={s} />
        ))}
        {p.tip && <Rim n={p.tip} tip />}
      </div>
      {p.level.map(({ node, x, y, F }, i) => (
        <button
          key={node.c.id}
          type="button"
          data-circle={node.c.id}
          className="nest-hit"
          tabIndex={node.c.id === held || (i === 0 && !p.level.some((l) => l.node.c.id === held)) ? 0 : -1}
          aria-label={node.c.word || node.c.kids.length ? sayCircle(node.c) : `${sayCircle(node.c)}, ${SAYS[node.c.state]}`}
          style={at(x, y, { width: F * 2, height: F * 2 })}
          onFocus={() => onHold(node.c.id)}
          onClick={(e) => e.detail === 0 && onStep(node.c.id)}
        />
      ))}
      {p.files
        .filter((f) => f.o > 0.3)
        .map((f) => (
          <Diamonds key={f.node.c.id} f={f} first={f.node === stage.focus || f.node.c.id === held} onOpen={() => onFiles(f.node.c.id)} />
        ))}
    </div>
  )
}
