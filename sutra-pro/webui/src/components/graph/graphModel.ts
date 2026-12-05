/** graphModel — what every graph surface of Agent Org shares: the props of the pane, and the two hooks that turn a wire into a picture
 *  (validate + layout, keeping the last good one) and into "what changed" (the new-node flash, the screen-reader sentence).
 *  The Three.js scenes (three/WorkflowScene, three/OrgChartScene) and the one 2D fallback (WorkflowGraph2D) read the same model, so
 *  they draw the same layout. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { diff, layout as layoutGraph, validate, type Graph, type GraphViewWire, type Layout } from '../../three/graphLayout'
import { sentenceOf } from '../../three/graphRender'
import type { NodeMark } from '../../api/graph'

export type LiveState = 'live' | 'polling' | 'offline'
export type ViewMode = 'graph' | 'list'

export interface WorkflowGraphProps {
  /** The engine input to draw (the /api/graph answer, or chartToWire of a ChartView). */
  wire: GraphViewWire
  mode?: 'graph' | 'chart'
  view: ViewMode
  selectedId: string | null
  onSelect: (id: string) => void
  /** A click / Enter / Space on a node (open its chat or card). */
  onOpen?: (id: string) => void
  /** Org chart only: the nodes the selected change touched, and the team being viewed. */
  marks?: Record<string, NodeMark>
  ring?: string | null
  /** Node ids with an unseen message (a dot). */
  unread?: Set<string>
  live?: LiveState
  /** A fetch error from the screen: the banner shows, the last good picture stays. */
  error?: string | null
  onRetry?: () => void
  title?: string
  /** Find highlight: when set, the matched nodes stay lit, their ancestors dim, the rest fade. */
  dim?: { hits: Set<string>; ancestors: Set<string> } | null
}

/** What a stage (a scene or the 2D fallback) is handed by the pane: the picture and the states drawn on it. */
export interface GraphStageProps {
  layout: Layout
  mode: 'graph' | 'chart'
  selectedId: string | null
  /** A click / Enter / Space on a node. */
  onActivate: (id: string) => void
  marks?: Record<string, NodeMark>
  ring?: string | null
  unread?: Set<string>
  /** Nodes that just appeared (they flash for a moment). */
  fresh: Set<string>
  dim?: { hits: Set<string>; ancestors: Set<string> } | null
  /** Bumped by the pane's Fit button: the stage puts the whole drawing back in view. */
  fitTick: number
  title: string
}

const FRESH_MS = 1200

/** `prefers-reduced-motion: reduce`, read now (the flash and the scenes stay still under it). */
export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** validate + layout, keeping the last good picture when the data is not a graph (X5). */
export function useGraphLayout(wire: GraphViewWire): { layout: Layout | null; graph: Graph | null; badData: boolean } {
  const last = useRef<{ layout: Layout; graph: Graph } | null>(null)
  return useMemo(() => {
    try {
      const { graph } = validate(wire)
      const laid = layoutGraph(graph)
      last.current = { layout: laid, graph }
      return { layout: laid, graph, badData: false }
    } catch {
      return { layout: last.current?.layout ?? null, graph: last.current?.graph ?? null, badData: true }
    }
  }, [wire])
}

/** The new-node flash (not under reduced motion) and the one screen-reader sentence on what changed since the last graph. */
export function useGraphChanges(graph: Graph | null): { fresh: Set<string>; sentence: string } {
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [sentence, setSentence] = useState('')
  const prev = useRef<Graph | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!graph) return
    const before = prev.current
    if (before) {
      const d = diff(before, graph)
      if (d.added.length && !prefersReducedMotion()) {
        setFresh(new Set(d.added))
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => setFresh(new Set()), FRESH_MS)
      }
      const said = sentenceOf(before, graph)
      if (said !== '') setSentence(said)
    }
    prev.current = graph
  }, [graph])
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  return { fresh, sentence }
}
