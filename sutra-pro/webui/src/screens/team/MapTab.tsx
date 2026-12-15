import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchRunMap } from '../../api/runMap'
import type { RunMap } from '../../api/runMap'
import { WebGLBoundary } from '../../three/WebGLBoundary'
import { layoutMap } from './map/mapLayout'
import type { LayoutMode } from './map/mapLayout'
import { buildSystemMap, connectionsOf, EDGE_LABEL, filterMap, KIND_LABEL, neighbourhood } from './map/systemMap'
import type { SysEdgeKind, SysKind, SysNode, SystemMap } from './map/systemMap'
import './map/system-map.css'

// Three.js is code-split: the scene loads only when the Map tab draws.
const SystemMapScene = lazy(() => import('../../three/SystemMapScene'))

/** How often a running run's map is read again. */
export const MAP_POLL_MS = 5000

export type MapRead = { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; map: RunMap }

/** The run's map (GET /api/map), read again every few seconds while the run is working. A failed read after a good one keeps the good one. */
export function useRunMap(dept: string, run: string | undefined, live: boolean): { read: MapRead; reload: () => void } {
  const [read, setRead] = useState<MapRead>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let gone = false
    const load = (): void => {
      fetchRunMap(dept, run).then(
        (map) => {
          if (gone) return
          setRead(map ? { status: 'ready', map } : { status: 'failed', message: 'The run answered with something that is not a map.' })
        },
        (e: unknown) => {
          if (gone) return
          setRead((prev) => (prev.status === 'ready' ? prev : { status: 'failed', message: e instanceof Error ? e.message : String(e) }))
        },
      )
    }
    load()
    const timer = live ? window.setInterval(load, MAP_POLL_MS) : undefined
    return () => {
      gone = true
      if (timer !== undefined) window.clearInterval(timer)
    }
  }, [dept, run, live, nonce])
  const reload = useCallback(() => {
    setRead({ status: 'loading' })
    setNonce((n) => n + 1)
  }, [])
  return { read, reload }
}

const KINDS: SysKind[] = ['artifact', 'workflow', 'agent', 'function']
const PLURAL: Record<SysKind, string> = { artifact: 'Artifacts', workflow: 'Workflows', agent: 'Agents', function: 'System functions' }
const EDGE_KINDS: SysEdgeKind[] = ['input', 'output', 'reads', 'runs', 'acts', 'talks']

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

function NodeButton({ node, onSelect }: { node: SysNode; onSelect: (id: string) => void }): ReactElement {
  return (
    <button type="button" className={`smap-chip k-${node.kind}`} onClick={() => onSelect(node.id)}>
      <span className={`smap-dot t-${node.tone}`} aria-hidden="true" />
      <span className="trunc">{node.label}</span>
    </button>
  )
}

/** The selected node: what it is, its status, the facts its record holds, and everything it connects to (each a button to go there). */
function DetailPanel({
  map,
  node,
  focused,
  onFocus,
  onSelect,
  onClose,
}: {
  map: SystemMap
  node: SysNode
  focused: boolean
  onFocus: (on: boolean) => void
  onSelect: (id: string) => void
  onClose: () => void
}): ReactElement {
  const byId = new Map(map.nodes.map((n) => [n.id, n]))
  const groups = connectionsOf(map, node.id)
  const via = map.edges.filter((e) => e.from === node.id || e.to === node.id)
  return (
    <aside className="smap-panel" aria-label={`${KIND_LABEL[node.kind]}: ${node.label}`}>
      <header className="smap-panel-head">
        <span className={`smap-kind k-${node.kind}`}>{`${KIND_LABEL[node.kind]} · ${node.role}`}</span>
        <button type="button" className="smap-close" onClick={onClose} aria-label="Close the details">
          ×
        </button>
      </header>
      <h3 className="smap-panel-title">{node.label}</h3>
      <p className="smap-status">
        <span className={`smap-dot t-${node.tone}`} aria-hidden="true" />
        {node.statusText}
      </p>
      {node.detail && <p className="smap-detail">{node.detail}</p>}
      <button type="button" className="smap-focus" aria-pressed={focused} onClick={() => onFocus(!focused)}>
        {focused ? 'Show the whole system' : 'Focus: only this and its links'}
      </button>
      {node.facts.length > 0 && (
        <dl className="smap-facts">
          {node.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="trunc" title={v}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {groups.length > 0 ? (
        groups.map((g) => (
          <section key={g.title} className="smap-conn">
            <h4>{`${g.title} (${g.ids.length})`}</h4>
            <div className="smap-chips">
              {g.ids.map((id) => {
                const n = byId.get(id)
                return n ? <NodeButton key={id} node={n} onSelect={onSelect} /> : null
              })}
            </div>
          </section>
        ))
      ) : (
        <p className="smap-detail">The run recorded no line to or from it.</p>
      )}
      {via.length > 0 && (
        <details className="smap-records">
          <summary>{`Where the lines come from (${via.length})`}</summary>
          <ul>
            {via.map((e) => (
              <li key={e.id}>
                <b>{e.label}</b>
                <small>{e.source}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </aside>
  )
}

/** The map as lists, one per kind, each node with what it connects to: the view without WebGL, and a view of its own. */
function MapList({ map, onSelect, selected }: { map: SystemMap; onSelect: (id: string) => void; selected: string | null }): ReactElement {
  return (
    <div className="smap-list">
      {KINDS.map((k) => {
        const ns = map.nodes.filter((n) => n.kind === k)
        if (!ns.length) return null
        return (
          <section key={k} aria-label={PLURAL[k]}>
            <h3 className="team-kicker">{`${PLURAL[k]} (${ns.length})`}</h3>
            <ul>
              {ns.map((n) => {
                const links = connectionsOf(map, n.id)
                return (
                  <li key={n.id}>
                    <button type="button" className={`smap-row${n.id === selected ? ' on' : ''}`} onClick={() => onSelect(n.id)} aria-pressed={n.id === selected}>
                      <span className={`smap-dot t-${n.tone}`} aria-hidden="true" />
                      <b className="trunc">{n.label}</b>
                      <small className="trunc">{`${n.role} · ${n.statusText}`}</small>
                      <small className="smap-row-links trunc">{links.map((g) => `${g.title.toLowerCase()} ${g.ids.length}`).join(' · ') || 'no recorded lines'}</small>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function Legend(): ReactElement {
  return (
    <div className="smap-legend" aria-label="Legend">
      {KINDS.map((k) => (
        <span key={k} className="smap-legend-item">
          <i className={`smap-swatch k-${k}`} aria-hidden="true" />
          {KIND_LABEL[k]}
        </span>
      ))}
      {EDGE_KINDS.map((k) => (
        <span key={k} className="smap-legend-item">
          <i className={`smap-stroke e-${k}`} aria-hidden="true" />
          {EDGE_LABEL[k]}
        </span>
      ))}
    </div>
  )
}

/** The Map tab (D681): the run's system as Artifact -> Workflow -> Artifact, with the agents that run the workflows, drawn from the run's
 *  own records (GET /api/map). Read only: it reads the map and draws it; it starts, stops and changes nothing. */
export function MapTab({ dept, run, live }: { dept: string; run: string | undefined; live: boolean }): ReactElement {
  const { read, reload } = useRunMap(dept, run, live)
  const [show, setShow] = useState<ReadonlySet<SysKind>>(() => new Set(KINDS))
  const [view, setView] = useState<LayoutMode | 'list'>('network')
  const [focus, setFocus] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [fitKey, setFitKey] = useState(0)

  const full = useMemo(() => (read.status === 'ready' ? buildSystemMap(read.map) : null), [read])
  const kinds = useMemo(() => (full ? filterMap(full, show) : null), [full, show])
  // Focus: the selected node and what is one line away from it (the panel's button turns it on and off)
  const shown = useMemo(() => (kinds && focus && selected ? neighbourhood(kinds, selected) : kinds), [kinds, focus, selected])
  const layout = useMemo(() => (shown ? layoutMap(shown, view === 'flow' ? 'flow' : 'network') : null), [shown, view])
  const node = shown && selected ? (shown.nodes.find((n) => n.id === selected) ?? null) : null
  const close = (): void => {
    setSelected(null)
    setFocus(false)
  }

  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setSelected(null)
        setFocus(false)
      }
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  if (read.status === 'loading') {
    return (
      <p className="team-none" role="status">
        Reading the map…
      </p>
    )
  }
  if (read.status === 'failed' || !full || !shown || !layout) {
    return (
      <div className="smap-empty" role="alert">
        <p>{`The map of this run could not be read. ${read.status === 'failed' ? read.message : ''}`.trim()}</p>
        <button type="button" className="btn" onClick={reload}>
          Try again
        </button>
      </div>
    )
  }
  const flowCount = full.nodes.filter((n) => n.kind === 'artifact' || n.kind === 'workflow').length
  if (flowCount === 0) {
    return (
      <div className="smap-empty" role="status">
        <p>Nothing to map yet. Artifacts and workflows appear here as the team plans and makes them.</p>
      </div>
    )
  }
  const n = (k: SysKind): number => full.nodes.filter((x) => x.kind === k).length
  const toggle = (k: SysKind): void => {
    const next = new Set(show)
    if (next.has(k)) next.delete(k)
    else next.add(k)
    setShow(next)
  }
  const find = (): void => {
    const q = query.trim().toLowerCase()
    if (!q) return
    const hit = shown.nodes.find((x) => x.label.toLowerCase().includes(q) || x.role.toLowerCase().includes(q))
    setSelected(hit ? hit.id : null)
  }
  const summary = `${count(n('artifact'), 'artifact')}, ${count(n('workflow'), 'workflow')}, ${count(n('agent'), 'agent')}, ${count(n('function'), 'system function')} and ${count(full.edges.length, 'recorded line')}`
  const list = <MapList map={shown} onSelect={setSelected} selected={selected} />

  return (
    <div className="smap">
      <div className="smap-head">
        <div>
          <span className="team-kicker">System map</span>
          <p className="smap-summary">
            {summary}
            {read.map.state ? ` · ${read.map.state}` : ''}
            {read.map.live && <span className="smap-live"> · live</span>}
          </p>
        </div>
        <div className="smap-tools" role="toolbar" aria-label="Map tools">
          {KINDS.map((k) => (
            <button key={k} type="button" className={`smap-toggle k-${k}${show.has(k) ? ' on' : ''}`} aria-pressed={show.has(k)} onClick={() => toggle(k)}>
              {`${PLURAL[k]} ${n(k)}`}
            </button>
          ))}
          <form
            className="smap-find"
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              find()
            }}
          >
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a node" aria-label="Find a node by name" />
          </form>
          <div className="smap-seg" role="group" aria-label="View">
            <button type="button" className={view === 'network' ? 'on' : ''} aria-pressed={view === 'network'} onClick={() => setView('network')}>
              Network
            </button>
            <button type="button" className={view === 'flow' ? 'on' : ''} aria-pressed={view === 'flow'} onClick={() => setView('flow')}>
              Flow
            </button>
            <button type="button" className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}>
              List
            </button>
          </div>
          {view !== 'list' && (
            <button type="button" className="smap-fit" onClick={() => setFitKey((k) => k + 1)}>
              Fit all
            </button>
          )}
        </div>
      </div>

      <div className={`smap-body${node ? ' with-panel' : ''}`}>
        <div className="smap-stage">
          {shown.nodes.length === 0 ? (
            <p className="team-none">Every kind is hidden. Turn one on above.</p>
          ) : view === 'list' ? (
            list
          ) : (
            <WebGLBoundary fallback={list}>
              <Suspense fallback={<div className="graph-loading">Drawing the map…</div>}>
                <SystemMapScene layout={layout} selected={selected} fitKey={fitKey} mode={view === 'flow' ? 'flow' : 'network'} label={`System map: ${summary}`} onSelect={(id) => (id ? setSelected(id) : close())} />
              </Suspense>
              <p className="smap-hint">Drag to pan, scroll or pinch to zoom. Hover a card to see what flows in and out of it; click it for its details. Esc closes them.</p>
            </WebGLBoundary>
          )}
        </div>
        {node && <DetailPanel map={shown} node={node} focused={focus} onFocus={setFocus} onSelect={setSelected} onClose={close} />}
      </div>

      <Legend />
      {full.notRecorded.length > 0 && (
        <details className="smap-records">
          <summary>{`Not recorded by this run (${full.notRecorded.length})`}</summary>
          <ul>
            {full.notRecorded.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
