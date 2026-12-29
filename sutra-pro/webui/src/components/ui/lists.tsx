import { createContext, useContext } from 'react'
import type { CSSProperties, MouseEvent, ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'

export interface Col {
  name: ReactNode
  /** A CSS grid width: `minmax(0, 1fr)`, `120px`. */
  width: string
  /** Numbers stand at the right. */
  right?: boolean
}
const Cols = createContext<ReadonlyArray<Col>>([])

/** A table: one line per thing, its name first. `bare` leaves the head out. */
export function Table({ label, cols, bare, children }: { label: string; cols: ReadonlyArray<Col>; bare?: boolean; children: ReactNode }): ReactElement {
  return (
    <Cols.Provider value={cols}>
      <div className="k-tbl" role="table" aria-label={label} style={{ '--cols': cols.map((c) => c.width).join(' ') } as CSSProperties}>
        {!bare && (
          <div className="k-tr th" role="row">
            {cols.map((c, i) => (
              <div key={i} role="columnheader" className={c.right ? 'r' : undefined}>
                {c.name}
              </div>
            ))}
          </div>
        )}
        {children}
      </div>
    </Cols.Provider>
  )
}

/** One line of a Table. With `onOpen` the whole line can be pressed, and its first cell is the button a keyboard finds. */
export function Row({ cells, on, onOpen, title }: { cells: ReadonlyArray<ReactNode>; on?: boolean; onOpen?: () => void; title?: string }): ReactElement {
  const cols = useContext(Cols)
  const press = (e: MouseEvent<HTMLDivElement>): void => {
    if (!(e.target as HTMLElement).closest('button, a, input, select, label')) onOpen?.()
  }
  return (
    <div className={`k-tr${onOpen ? ' go' : ''}${on ? ' on' : ''}`} role="row" title={title} aria-selected={on || undefined} onClick={onOpen ? press : undefined}>
      {cells.map((cell, i) => (
        <div key={i} role="cell" className={cols[i]?.right ? 'r' : undefined}>
          {i === 0 && onOpen ? (
            <button type="button" className="k-lk k-row" style={{ width: '100%' }} onClick={onOpen}>
              {cell}
            </button>
          ) : (
            cell
          )}
        </div>
      ))}
    </div>
  )
}

/** One thing in a list: a sign, its name, a quiet line under it, and something at the end. `to` opens a page, `onOpen` does something here. */
export function ListRow({ sign, head, sub, end, on, to, onOpen, title }: { sign?: ReactNode; head: ReactNode; sub?: ReactNode; end?: ReactNode; on?: boolean; to?: string; onOpen?: () => void; title?: string }): ReactElement {
  const inner = (
    <>
      {sign && <span className="sign">{sign}</span>}
      <span className="k-gr">
        <span className="k-b5 k-ell" style={{ display: 'block' }}>
          {head}
        </span>
        {sub && <span className="sub k-ell">{sub}</span>}
      </span>
      {end && <span className="end">{end}</span>}
    </>
  )
  const cls = `k-li${on ? ' on' : ''}`
  if (to !== undefined)
    return (
      <Link to={to} className={cls} title={title} aria-current={on || undefined}>
        {inner}
      </Link>
    )
  if (onOpen)
    return (
      <button type="button" className={cls} title={title} aria-pressed={on} onClick={onOpen}>
        {inner}
      </button>
    )
  return (
    <div className={cls} title={title}>
      {inner}
    </div>
  )
}

/** The small head of a group in a list, with how many there are. */
export const GroupHead = ({ children, n, end }: { children: ReactNode; n?: number; end?: ReactNode }): ReactElement => (
  <div className="k-grp">
    <span>{children}</span>
    {n !== undefined && <span className="n k-num">{n}</span>}
    {end && (
      <>
        <span className="k-gr" />
        {end}
      </>
    )}
  </div>
)

/** Facts, one per line: what it is, then its value. A row that is null or false is left out. */
export const KeyValue = ({ rows, width }: { rows: ReadonlyArray<readonly [ReactNode, ReactNode] | null | false>; width?: number }): ReactElement => (
  <dl className="k-kv" style={width ? ({ '--kv': `${width}px` } as CSSProperties) : undefined}>
    {rows.map(
      (row, i) =>
        row && (
          <div key={i} style={{ display: 'contents' }}>
            <dt>{row[0]}</dt>
            <dd>{row[1]}</dd>
          </div>
        ),
    )}
  </dl>
)

/** The head of a part of a page: its name, how many, and what to do with it at the right. */
export const Title = ({ children, n, end }: { children: ReactNode; n?: ReactNode; end?: ReactNode }): ReactElement => (
  <div className="k-title">
    <h2 className="k-t16">{children}</h2>
    {n !== undefined && <span className="k-num k-t12 k-m">{n}</span>}
    <span className="k-gr" />
    {end}
  </div>
)

/** A workflow by its number and its name: "W2 Fetch". */
export const Wf = ({ tag, name }: { tag?: string; name: ReactNode }): ReactElement => (
  <>
    {tag && <span className="k-wt">{tag} </span>}
    {name}
  </>
)
