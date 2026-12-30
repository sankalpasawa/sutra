import type { ReactElement } from 'react'
import { Button } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import { Mark } from '../../../components/ui/Mark'
import { NOT_SAID, type Laid, type Row } from './files'
import type { Frame } from './frame'
import { Diamond } from './MarksKey'
import type { NestNode } from './nest'
import { fileName, fullName } from './words'

export interface FilesProps {
  node: NestNode
  laid: Laid
  frame: Frame
  picked: string
  say: string
  onHot: (key: string) => void
  onPick: (path: string) => void
  /** Opens a file on the Files tab; '' opens the tab. */
  onOpen: (path: string) => void
  onWalk: (to: NestNode, path: string) => void
  onFar: () => void
}

const NOBODY = 'No other workflow reads this. It is part of the result.'
const hover = (key: string, onHot: (key: string) => void): object => ({ onPointerEnter: () => onHot(key), onPointerLeave: () => onHot(''), onFocus: () => onHot(key), onBlur: () => onHot('') })

/** The words beside and in the circle whose files lie open. The lines and the diamonds between them are drawn by the scene, at the same places. */
export function FilesNear({ node, laid, frame, picked, say, onHot, onPick, onOpen, onWalk, onFar }: FilesProps): ReactElement {
  const at = frame.files, one = node.kids.length === 0, gutter = frame.W < 900 ? 8 : 44
  const go = (r: Row): void => {
    if (r.kind === 'more') onFar()
    else if (r.kind === 'charter') onOpen(r.path)
    else if (r.node) onWalk(r.node, r.path)
  }
  const top = (rows: readonly Row[]): number => (rows[0]?.y ?? at.y) - 46
  const chosen = picked || (laid.own.length === 1 && !laid.own[0]!.will ? laid.own[0]!.path : '')
  return (
    <div className="rm-near" role="group" aria-label={say}>
      {laid.left.length > 0 && (
        <span className="h" style={{ right: frame.W - at.from + 14, top: top(laid.left) }}>
          Made from
        </span>
      )}
      {laid.left.map((r) => (
        <button key={r.key} type="button" className={`rm-end left ${r.lit}`} style={{ left: gutter, width: at.from + 14 - gutter, top: r.y - 21 }} onClick={() => go(r)} {...hover(r.key, onHot)}>
          <span className="a" title={r.path || r.name}>
            {r.kind === 'flow' && <span className="k-wt">{r.tag} </span>}
            {r.name}
          </span>
          <span className="b">
            {r.kind === 'file' && <span className="k-wt">{r.tag} </span>}
            {r.sub}
          </span>
          {r.kind === 'flow' && r.node && (
            <span className="m">
              <Mark state={r.node.state} />
            </span>
          )}
        </button>
      ))}
      {one && (
        <div className="rm-mid" style={{ left: at.x - at.r + 24, width: at.r * 2 - 48, top: laid.title }}>
          <span className="k-wt">{node.tag}</span>
          <b title={node.name}>{node.name}</b>
        </div>
      )}
      {laid.own.map((o) => (
        <button
          key={o.key}
          type="button"
          className={`rm-own ${o.lit}`}
          style={{ right: frame.W - at.x - o.edge - 4, maxWidth: o.edge * 2 - 4, top: o.y - 14 }}
          disabled={o.will}
          aria-pressed={o.path && !o.will ? o.path === chosen : undefined}
          title={o.will ? `${o.path || o.name}: not made yet` : o.path ? `${o.path}: press again to open it` : undefined}
          onClick={() => (o.path === '' || o.path === chosen ? onOpen(o.path) : onPick(o.path))}
          {...hover(o.key, onHot)}
        >
          <span className="a">{o.name}</span>
        </button>
      ))}
      <span className="h" style={{ left: at.to + 18, top: laid.right.length ? top(laid.right) : at.y - 46 }}>
        Read by
      </span>
      {laid.right.map((r) => (
        <button key={r.key} type="button" className={`rm-end right ${r.lit}`} style={{ left: at.to - 14, right: Math.max(8, frame.band.right - 16), top: r.y - 21 }} onClick={() => go(r)} {...hover(r.key, onHot)}>
          <span className="m">{r.node ? <Mark state={r.node.state} /> : <Icon name="more" size={16} />}</span>
          <span className="a" title={r.name}>
            {r.tag && <span className="k-wt">{r.tag} </span>}
            {r.name}
          </span>
          <span className="b">{r.sub}</span>
        </button>
      ))}
      {laid.right.length === 0 && (
        <p className="o" style={{ left: at.to + 18, right: frame.band.right, top: at.y - 18 }}>
          {NOBODY}
        </p>
      )}
      {one && chosen && (
        <div className="rm-open" style={{ left: at.x - 200, top: at.y + at.r + 18 }}>
          <Button icon="file" onClick={() => onOpen(chosen)}>
            Open {fileName(chosen)}
          </Button>
        </div>
      )}
    </div>
  )
}

/** The same links as a card, beside the whole picture, or beside the list where nothing can be drawn. */
export function FilesFar({ node, laid, say, onHot, onOpen, onWalk }: FilesProps): ReactElement {
  const row = (r: Row, file: boolean): ReactElement => (
    <button key={r.key} type="button" className={`rm-row ${r.lit}`} title={r.sub} onClick={() => (r.kind === 'charter' ? onOpen(r.path) : r.node && onWalk(r.node, r.path))} {...hover(r.key, onHot)}>
      {file && r.kind !== 'flow' ? <Diamond /> : r.node && <Mark state={r.node.state} />}
      <span className="k-gr k-ell">
        {(!file || r.kind === 'flow') && <span className="k-wt">{r.tag} </span>}
        {r.name}
      </span>
      {file && r.kind === 'file' && <span className="e">{r.tag}</span>}
      {r.kind === 'flow' && r.sub.includes(NOT_SAID) && <span className="e">file not recorded</span>}
    </button>
  )
  return (
    <section className="rm-card far" aria-label={say}>
      <div className="rm-head">
        <span className="k-gr">
          <b title={fullName(node)}>
            {node.tag && <span className="k-wt">{node.tag} </span>}
            {node.name}
          </b>
        </span>
      </div>
      <div className="rm-rows">
        {laid.left.length > 0 && <span className="h">Made from</span>}
        {laid.left.map((r) => row(r, true))}
        <span className="h">Read by</span>
        {laid.right.map((r) => row(r, false))}
        {laid.right.length === 0 && <p className="o">{NOBODY}</p>}
      </div>
    </section>
  )
}
