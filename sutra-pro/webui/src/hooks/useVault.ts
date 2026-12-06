import { useCallback, useEffect, useState } from 'react'
import type { GraphData, VaultNode, VaultNote, VaultRef, VaultTree } from '../api/types'
import type { VaultGlobalGraph } from '../api/live'
import { fetchVaultGlobalGraph, fetchVaultLinks, fetchVaultLocalGraph, fetchVaultNote, fetchVaultRunPage, fetchVaultTree } from '../api/live'

/** The vault views, read from /api/vault/* only (SUTRA_VAULT_V1): they start loading, then are ready or say why not. There is no
 *  sample vault to fall back on, so a server without the vault shows the server's own words. */

export interface Loaded<T> {
  status: 'loading' | 'ready' | 'error'
  data: T | null
  error: string
}

const failure = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'The vault could not be read.')

export interface VaultTreeState extends Loaded<VaultTree> {
  /** Read the next page of a run the tree did not list in full (the group's `more`); a second call while one is on its way is ignored. */
  loadMore: (groupKey: string) => void
  /** The groups being read now, and the groups whose last read failed (with the reason). */
  moreBusy: ReadonlySet<string>
  moreError: Readonly<Record<string, string>>
}

/** The same tree with `added` notes at the end of the group `key`; the group's `more` moves on to `next` (or goes when there is no more). */
function withMore(tree: VaultTree, key: string, added: VaultNode[], next: number | null): VaultTree {
  const parentOf = new Map(tree.parentOf)
  const walk = (nodes: VaultNode[]): VaultNode[] =>
    nodes.map((n) => {
      if (n.kind !== 'group') return n
      if (n.key !== key) return { ...n, children: walk(n.children) }
      const have = new Set(n.children.map((c) => c.key))
      const fresh = added.filter((c) => !have.has(c.key) && !parentOf.has(c.key))
      for (const c of fresh) parentOf.set(c.key, key)
      const { more, ...rest } = n
      void more
      return { ...rest, ...(next !== null && n.more ? { more: { ref: n.more.ref, offset: next } } : {}), children: [...n.children, ...fresh] }
    })
  return { ...tree, roots: walk(tree.roots), parentOf, rows: tree.rows + added.length }
}

/** The tree, fetched once when the screen opens. */
export function useVaultTree(): VaultTreeState {
  const [state, setState] = useState<Loaded<VaultTree>>({ status: 'loading', data: null, error: '' })
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set())
  const [errors, setErrors] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    fetchVaultTree().then(
      (data) => alive && setState({ status: 'ready', data, error: '' }),
      (e: unknown) => alive && setState({ status: 'error', data: null, error: failure(e) }),
    )
    return () => {
      alive = false
    }
  }, [])
  const find = (nodes: VaultNode[], key: string): VaultNode | null => {
    for (const n of nodes) {
      if (n.key === key) return n
      const hit = n.kind === 'group' ? find(n.children, key) : null
      if (hit) return hit
    }
    return null
  }
  const loadMore = (groupKey: string): void => {
    const group = state.data ? find(state.data.roots, groupKey) : null
    if (!group?.more || busy.has(groupKey)) return
    const { ref, offset } = group.more
    setBusy((b) => new Set(b).add(groupKey))
    setErrors(({ [groupKey]: _gone, ...rest }) => rest)
    fetchVaultRunPage(ref, offset).then(
      ({ nodes, next }) => {
        setState((cur) => (cur.data ? { ...cur, data: withMore(cur.data, groupKey, nodes, next) } : cur))
        setBusy((b) => new Set([...b].filter((k) => k !== groupKey)))
      },
      (e: unknown) => {
        setErrors((cur) => ({ ...cur, [groupKey]: failure(e) }))
        setBusy((b) => new Set([...b].filter((k) => k !== groupKey)))
      },
    )
  }
  return { ...state, loadMore, moreBusy: busy, moreError: errors }
}

export interface VaultNoteState {
  /** `idle`: no note is selected. */
  status: 'idle' | 'loading' | 'ready' | 'error'
  note: VaultNote | null
  error: string
  /** The note itself arrived but its links or its local graph did not. */
  problems: { links?: string; graph?: string }
}

/** A link row names WHAT it points at (its kind and department, as the note's local graph knows them); until the graph is read, or for a target it
 *  does not hold, the row says how it links, which is all the links read tells. */
export function describeLinks(links: VaultRef[], graph: GraphData): VaultRef[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  return links.map((l) => {
    const target = byId.get(l.id)
    return target?.kind ? { ...l, note: [target.kind, target.group].filter(Boolean).join(' · ') } : l
  })
}

const IDLE: VaultNoteState = { status: 'idle', note: null, error: '', problems: {} }

/** One note: the document first, then its links and its local graph (each fills in on its own, a failure of one never hides the note). */
export function useVaultNote(id: string): VaultNoteState {
  const [held, setHeld] = useState<{ id: string; state: VaultNoteState }>({ id: '', state: IDLE })
  useEffect(() => {
    if (!id) return
    let alive = true
    const patch = (fn: (s: VaultNoteState) => VaultNoteState): void => setHeld((h) => (alive && h.id === id ? { id, state: fn(h.state) } : h))
    setHeld({ id, state: { status: 'loading', note: null, error: '', problems: {} } })
    fetchVaultNote(id).then(
      (note) => {
        if (!alive) return
        patch(() => ({ status: 'ready', note, error: '', problems: {} }))
        fetchVaultLinks(id).then(
          (l) => patch((s) => (s.note ? { ...s, note: { ...s.note, links: describeLinks(l.links, s.note.graph), backlinks: l.backlinks } } : s)),
          (e: unknown) => patch((s) => ({ ...s, problems: { ...s.problems, links: failure(e) } })),
        )
        fetchVaultLocalGraph(id).then(
          (graph) => patch((s) => (s.note ? { ...s, note: { ...s.note, graph, links: describeLinks(s.note.links, graph) } } : s)),
          (e: unknown) => patch((s) => ({ ...s, problems: { ...s.problems, graph: failure(e) } })),
        )
      },
      (e: unknown) => patch(() => ({ status: 'error', note: null, error: failure(e), problems: {} })),
    )
    return () => {
      alive = false
    }
  }, [id])
  if (!id) return IDLE
  // the selection moved on and the new note has not been asked for yet: never show the old one under the new address
  return held.id === id ? held.state : { status: 'loading', note: null, error: '', problems: {} }
}

export interface VaultGlobalGraphState extends Loaded<VaultGlobalGraph> {
  /** The group the graph was asked to open (`?expand=`), with the name it had on the cluster that was clicked; null = the whole graph. */
  opened: { group: string; name: string } | null
  /** Open one group of a clustered graph (an `expand=<group>` read), or null to go back to the groups. */
  open: (group: string | null, name?: string) => void
}

/** The whole-corpus graph, read when `enabled` turns true (the overlay opens). Above the server's cap it is clustered (one node per
 *  group): `open(group)` then reads that group's notes (`?expand=<group>`), `open(null)` goes back. The graph on screen stays while the next
 *  one is read, so opening a group never blanks the stage. */
export function useVaultGlobalGraph(enabled: boolean): VaultGlobalGraphState {
  const [state, setState] = useState<Loaded<VaultGlobalGraph>>({ status: 'loading', data: null, error: '' })
  const [opened, setOpened] = useState<{ group: string; name: string } | null>(null)
  const group = opened ? opened.group : null
  useEffect(() => {
    if (!enabled) return
    let alive = true
    setState((prev) => ({ status: 'loading', data: prev.data, error: '' }))
    fetchVaultGlobalGraph(group).then(
      (data) => alive && setState({ status: 'ready', data, error: '' }),
      (e: unknown) => alive && setState((prev) => ({ status: 'error', data: prev.data, error: failure(e) })),
    )
    return () => {
      alive = false
    }
  }, [enabled, group])
  const open = useCallback((next: string | null, name = ''): void => setOpened(next === null ? null : { group: next, name: name || next }), [])
  return { ...state, opened, open }
}
