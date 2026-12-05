import type { ReactElement } from 'react'
import { motion } from 'framer-motion'
import type { GraphData } from '../../api/types'
import type { Loaded } from '../../hooks/useVault'
import { Icon } from '../../components/ui/Icon'
import { GraphView } from '../../three/GraphView'
import { DUR, EASE_OUT } from '../../motion/transitions'

/** The whole-corpus graph (deck screen 11 "Open graph"), as an overlay. */
export function GlobalGraphOverlay({
  state,
  selectedId,
  onClose,
  onSelect,
}: {
  state: Loaded<GraphData>
  selectedId: string
  onClose: () => void
  onSelect: (id: string) => void
}): ReactElement {
  const data = state.data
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
        <span className="vglobal-sub">{data ? `${data.nodes.length} nodes · color = department` : ''}</span>
        <span className="vsp" />
        <button type="button" className="gbtn" onClick={onClose}>
          <Icon name="close" size={15} />
          Close
        </button>
      </div>
      <div className="vglobal-stage">
        {data ? (
          <GraphView data={data} selectedId={selectedId} onSelect={onSelect} fallbackSize={560} />
        ) : (
          <p className="vlempty" role={state.status === 'error' ? 'alert' : 'status'}>
            {state.status === 'error' ? state.error : 'Loading the graph…'}
          </p>
        )}
      </div>
    </motion.div>
  )
}
