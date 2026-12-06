import type { ReactElement } from 'react'
import type { VaultNote, VaultRef } from '../../api/types'
import type { VaultNoteState } from '../../hooks/useVault'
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

/** The right pane: the local graph (this note + 1-hop neighbours), outgoing links and backlinks (deck screen 11), all read from
 *  /api/vault/graph and /api/vault/links. With no note it says so; a part that could not be read says that instead of showing zero. */
export function LinksPane({ state, onSelect }: { state: VaultNoteState; onSelect: (id: string) => void }): ReactElement {
  const note: VaultNote | null = state.note
  if (!note) {
    return (
      <aside className="vlinks" aria-label="Links and graph">
        <div className="vlsec">
          <h3>Local graph</h3>
          <p className="vlempty">Pick a note to see its graph, links and backlinks.</p>
        </div>
      </aside>
    )
  }
  return (
    <aside className="vlinks" aria-label="Links and graph">
      <div className="vlsec">
        <h3>Local graph</h3>
        {state.problems.graph ? (
          <p className="vlempty" role="alert">
            {state.problems.graph}
          </p>
        ) : (
          <div className="vgraph-wrap">
            <div className="vgraph-canvas">
              <GraphView data={note.graph} selectedId={note.id} onSelect={onSelect} fallbackSize={300} />
            </div>
            <span className="vglabel">this note and its neighbours · color = department</span>
          </div>
        )}
      </div>

      <div className="vlsec">
        <h3>
          Links <span className="vct">{note.links.length}</span>
        </h3>
        {state.problems.links ? (
          <p className="vlempty" role="alert">
            {state.problems.links}
          </p>
        ) : note.links.length > 0 ? (
          note.links.map((l) => <LinkRow key={l.id} r={l} onSelect={onSelect} />)
        ) : (
          <div className="vlempty">No links yet.</div>
        )}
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
