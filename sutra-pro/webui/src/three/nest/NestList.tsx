import { useEffect } from 'react'
import type { ReactElement } from 'react'
import { Mark, SAYS } from '../../components/ui/Mark'
import type { NestCircle } from './circle'
import './nest.css'

const holds = (c: NestCircle, id: string): boolean => c.id === id || c.kids.some((k) => holds(k, id))

export interface NestListProps {
  tree: NestCircle
  at: string
  onStep: (id: string) => void
  onFiles?: (id: string) => void
  /** Where a single circle opens beside the picture, it does so from here too. */
  onOpen?: (id: string) => void
  /** Told when the list takes the place of the picture, and when it gives it back. */
  onShown?: (shown: boolean) => void
}
/** The same circles as a list in lists, for a computer that cannot draw them: it says and opens the same. */
export function NestList({ tree, at, onStep, onFiles, onOpen, onShown }: NestListProps): ReactElement {
  useEffect(() => {
    onShown?.(true)
    return () => onShown?.(false)
  }, [onShown])
  const row = (c: NestCircle): ReactElement => {
    const open = c.kids.length > 0 && (c === tree || holds(c, at))
    return (
      <li key={c.id}>
        <div className="k-row">
          <button type="button" className="k-li" aria-current={c.id === at ? 'true' : undefined} aria-expanded={c.kids.length ? open : undefined} onClick={() => (onOpen && c.kids.length === 0 && c !== tree ? onOpen : onStep)(c.id)}>
            <span className="sign">
              <Mark state={c.state} />
            </span>
            <span className="k-gr k-ell">
              {c.tag && <span className="k-wt">{c.tag} </span>}
              {c.name}
              {c.news && <span className="k-m">, a message you have not read</span>}
            </span>
            <span className="end">{c.kids.length ? `${c.done} of ${c.total} done` : c.word || SAYS[c.state]}</span>
          </button>
          {onFiles && c.files > 0 && c.kids.length === 0 && (
            <button type="button" className="btn ghost sm" onClick={() => onFiles(c.id)}>
              {c.files === 1 ? '1 file' : `${c.files} files`}
            </button>
          )}
        </div>
        {open && <ul>{c.kids.map(row)}</ul>}
      </li>
    )
  }
  return <ul className="nest-list">{row(tree)}</ul>
}
