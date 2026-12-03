import type { ReactElement } from 'react'
import type { VaultNote, VaultRef } from '../../api/types'
import { Icon } from '../../components/ui/Icon'
import { GraphView } from '../../three/GraphView'

function LinkRow({ r, onSelect }: { r: VaultRef; onSelect: (id: string) => void }): ReactElement {
  return (
    <button type="button" className="vlrow" onClick={() => onSelect(r.id)}>
      <Icon name="file" size={13} className="vmd" />
      <span className="vlmeta">
        <span className="vlnm">{r.title}</span>
        <span className="vlq">{r.note}</span>
      </span>
    </button>
  )
}

/** The right pane: the local graph (this note + 1-hop neighbours), outgoing links
 *  and backlinks (deck screen 11). */
export function LinksPane({ note, onSelect }: { note: VaultNote; onSelect: (id: string) => void }): ReactElement {
  return (
    <aside className="vlinks" aria-label="Links and graph">
      <div className="vlsec">
        <h3>Local graph</h3>
        <div className="vgraph-wrap">
          <GraphView data={note.graph} selectedId={note.id} onSelect={onSelect} fallbackSize={300} />
          <span className="vglabel">this note and its neighbours · color = department</span>
        </div>
      </div>

      <div className="vlsec">
        <h3>
          Links <span className="vct">{note.links.length}</span>
        </h3>
        {note.links.map((l) => (
          <LinkRow key={l.id} r={l} onSelect={onSelect} />
        ))}
      </div>

      <div className="vlsec">
        <h3>
          Backlinks <span className="vct">{note.backlinks.length}</span>
        </h3>
        {note.backlinks.length > 0 ? (
          note.backlinks.map((l) => <LinkRow key={l.id} r={l} onSelect={onSelect} />)
        ) : (
          <div className="vlempty">No backlinks yet.</div>
        )}
      </div>
    </aside>
  )
}
