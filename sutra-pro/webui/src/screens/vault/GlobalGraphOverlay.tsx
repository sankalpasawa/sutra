import type { ReactElement } from 'react'
import { motion } from 'framer-motion'
import { clusterGroupOf } from '../../api/live'
import type { VaultGlobalGraphState } from '../../hooks/useVault'
import { Icon } from '../../components/ui/Icon'
import { GraphView } from '../../three/GraphView'
import { DUR, EASE_OUT } from '../../motion/transitions'

/** A cluster's label is `Name (count)`: the name alone is what the header says when that group is opened. */
const nameOfCluster = (label: string): string => label.replace(/\s*\(\d[\d,]*\)$/, '')

/** What the header says about the graph on screen. */
function summary(state: VaultGlobalGraphState): string {
  const data = state.data
  if (!data) return ''
  const n = data.graph.nodes.length
  if (!data.clustered) return `${n} nodes · color = department`
  if (data.expand) return `Notes in ${state.opened?.name ?? data.expand} · ${n} nodes · other groups stay as one node each`
  return `${n} groups · showing departments; open one to see its notes`
}

/** The whole-corpus graph (deck screen 11 "Open graph"), as an overlay. A small corpus is every note. Above the server's cap the graph
 *  is one node per group (a department, the library, the loose notes): a click on one reads that group's notes, "All groups" goes back,
 *  and a click on a note opens it. */
export function GlobalGraphOverlay({
  state,
  selectedId,
  onClose,
  onSelect,
}: {
  state: VaultGlobalGraphState
  selectedId: string
  onClose: () => void
  /** A node that is not a cluster. */
  onSelect: (id: string) => void
}): ReactElement {
  const data = state.data
  const select = (id: string): void => {
    const group = clusterGroupOf(id)
    if (group === null) {
      onSelect(id)
      return
    }
    const node = data?.graph.nodes.find((n) => n.id === id)
    state.open(group, node ? nameOfCluster(node.label) : group)
  }
  return (
    <motion.div
      className="vglobal"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: DUR.fast, ease: EASE_OUT }}
      role="dialog"
      aria-label="Vault graph"
    >
      <div className="vglobal-bar">
        <span className="vglobal-title bric">Vault graph</span>
        {/* a failed read of a group says so here and leaves the graph that was on screen */}
        <span className="vglobal-sub" role={data && state.status === 'error' ? 'alert' : undefined}>
          {data && state.status === 'error' ? state.error : summary(state)}
        </span>
        <span className="vsp" />
        {data?.clustered && state.opened && (
          <button type="button" className="gbtn" onClick={() => state.open(null)}>
            All groups
          </button>
        )}
        <button type="button" className="gbtn" onClick={onClose}>
          <Icon name="close" size={15} />
          Close
        </button>
      </div>
      <div className="vglobal-stage">
        {data && data.graph.nodes.length === 0 ? (
          <p className="vglobal-empty" role="status">
            Nothing filed yet
          </p>
        ) : data ? (
          <GraphView data={data.graph} selectedId={selectedId} onSelect={select} fallbackSize={560} />
        ) : (
          <p className="vlempty" role={state.status === 'error' ? 'alert' : 'status'}>
            {state.status === 'error' ? state.error : 'Loading the graph…'}
          </p>
        )}
      </div>
    </motion.div>
  )
}
