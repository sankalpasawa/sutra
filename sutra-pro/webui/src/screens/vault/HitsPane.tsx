import type { ReactElement } from 'react'
import { Button } from '../../components/ui/Button'
import { Marked } from '../../components/ui/Marked'
import { Failed } from '../../components/ui/States'
import { day } from '../../lib/when'
import { several } from '../team/side/words'
import type { VaultMap } from './tree'
import type { VaultSearch } from './useSearch'

/** What the search came to, in one line. Of how many projects can only be said when all the notes are here. */
export function foundWords(search: VaultSearch): string {
  const { total, hits } = search
  if (total === 0) return `No note says “${search.answered}”.`
  const projects = new Set(hits.map((h) => h.where).filter(Boolean)).size
  return `${several(total, 'note')}${hits.length >= total && projects > 0 ? ` in ${several(projects, 'project')}` : ''}`
}

/** The notes that have the words, each with the line that has them. */
export function HitsPane({ search, map, picked, onOpen }: { search: VaultSearch; map: VaultMap | null; picked: string; onOpen: (path: string) => void }): ReactElement {
  if (search.failed) return <Failed left title="The search did not work" text="Sutra Pro did not answer. Try other words, or the same ones again." onRetry={search.again} />
  if (!search.answered) return <p className="vt-say" role="status">Looking…</p>
  const words = [search.answered], left = search.total - search.hits.length
  return (
    <div className="vt-hits" aria-busy={search.busy}>
      <p className="vt-say" role="status">{foundWords(search)}</p>
      <ul>
        {search.hits.map((h) => {
          const at = map?.at.get(h.id)
          return (
            <li key={h.id}>
              <button type="button" className={`k-li${h.id === picked ? ' on' : ''}`} aria-current={h.id === picked || undefined} onClick={() => onOpen(h.id)}>
                <span className="k-gr">
                  <b className="k-b5"><Marked text={h.title} words={words} /></b>
                  {h.snippet && <span className="line"><Marked text={h.snippet} words={words} /></span>}
                  <small>{[at?.place.name ?? h.where, day(at?.note.at)].filter(Boolean).join(', ')}</small>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {left > 0 && (
        <Button look="ghost" small disabled={search.busy} onClick={search.more}>
          {`Show more, ${left.toLocaleString('en-US')} left`}
        </Button>
      )}
    </div>
  )
}
