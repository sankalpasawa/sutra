/* The Map of a team's run (map/1, D682): what the engine's `j2_map.build` draws from the run's own records. Read only:
 *
 *    GET /api/map?dept=[&run=]     the map of the live run (from its live state) or of a saved run (its folder)
 *
 * The route builds the map on every read and writes nothing (engine/views.py `map`). A run whose records the builder cannot read
 * answers with an error; the Map tab then says so and draws nothing.
 */
import { api } from './client'

/** One node of the map as the engine writes it. `kind`: person (the Requester), function (the five engine agents), engine (a team's
 *  step between two artifacts), work (an artifact: the Charter, a document, a spec, the site, a send). */
export interface MapNode {
  id: string
  kind: string
  label: string
  status: string
  detail: string
  tag: string
  version: number | null
  file: string
  workflows: string[]
  /** engine nodes: the team (persona) that ran the step's workflows. */
  persona: string
  /** function nodes: AI calls recorded for it, '' when none were recorded. */
  calls: number | null
  /** function nodes: who it waits on. */
  waitOn: string
  /** function nodes: seconds of AI calls and tokens, 0 when none were recorded. */
  seconds: number
  tokens: { input: number; output: number }
  /** a line the map adds about the node ("Every team reads the charter."), '' when none. */
  note: string
}

/** One recorded line of the map: producer -> consumer. `readers` names the workflows that read `from` (a read into a team's step). */
export interface MapEdge {
  from: string
  to: string
  kind: string
  label: string
  n: number | null
  readers: string[]
  /** The record the line was drawn from, as one short line ("workflows.json · W-4 · dependencies"). */
  source: string
}

/** One workflow of the run: what it reads (other workflows), the artifacts it made (`out`), and the artifact it sits on (`box`). */
export interface MapWorkflow {
  id: string
  name: string
  status: string
  box: string
  atoms: string
  checks: { passed: number; run: number }
  reads: string[]
  out: string[]
  /** Why the plan has it: what was missing before the work began. */
  purpose: string
  /** What you asked for that it takes care of, each in one sentence. */
  covers: string[]
  /** How the plan says it is made, '' when it says nothing. */
  method: string
  /** The kind of work the plan gave it ("design", "build"), '' when it gave none. */
  stage: string
  /** The round of the run that planned it; 1 is the first plan. */
  cycle: number | null
  /** The workflow that took its place, '' when it still counts. */
  later: string
  /** The workflow whose work it fixes, '' for a workflow of the plan. */
  revises: string
  /** It is built, and its program has not run with your real data yet. */
  awaitsRealRun?: boolean
  /** Nobody ever began it, because something that it needs was not built. */
  unbuilt?: boolean
  /** It was at work when the run was stopped: it was cut off, and did not fail. */
  stopped?: boolean
  /** It was cut off, and nothing of it is left to do: others did its work. */
  notNeeded?: boolean
  /** The files that the plan says it makes. */
  plans: string[]
  /** The files it wrote, each as last written. */
  files: MapFile[]
  /** Files of this run that it was handed by name. Most reads name only the workflow and stand in `reads` alone. */
  given: string[]
}

export interface MapFile {
  path: string
  size: number | null
  t: string
}

/** One workflow that the planner cut into several: `workflow` is the piece that kept the name and joins the others, and is one of `holds`. */
export interface MapGroup {
  id: string
  name: string
  workflow: string
  holds: string[]
}

export interface RunMap {
  run: string
  live: boolean
  state: string
  stateStatus: string
  checks: { passed: number; run: number }
  nodes: MapNode[]
  edges: MapEdge[]
  workflows: MapWorkflow[]
  groups: MapGroup[]
  notRecorded: string[]
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const numOr = (v: unknown, d: number | null): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [])
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : [])
const checks = (v: unknown): { passed: number; run: number } => ({ passed: numOr(obj(v).passed, 0) ?? 0, run: numOr(obj(v).run, 0) ?? 0 })

function sourceText(v: unknown): string {
  const s = obj(v)
  return [str(s.file), str(s.workflow), str(s.field), s.value === undefined || s.value === null ? '' : String(s.value)].filter(Boolean).join(' · ')
}

/** map/1 as the Map tab uses it; anything else (another schema, an error body) is null. Unknown fields are dropped, missing ones are empty. */
export function parseRunMap(raw: unknown): RunMap | null {
  const d = obj(raw)
  if (d.schema !== 'map/1' || !Array.isArray(d.nodes)) return null
  const nodes: MapNode[] = list(d.nodes)
    .filter((n) => str(n.id) && str(n.kind))
    .map((n) => ({
      id: str(n.id),
      kind: str(n.kind),
      label: str(n.label) || str(n.id),
      status: str(n.status) || 'idle',
      detail: str(n.detail),
      tag: str(n.tag),
      version: numOr(n.version, null),
      file: str(n.file),
      workflows: strs(n.workflows),
      persona: str(n.persona) || str(n.team),
      calls: numOr(n.calls, null),
      waitOn: str(n.wait_on),
      seconds: numOr(n.seconds, 0) ?? 0,
      tokens: { input: numOr(obj(n.tokens).input, 0) ?? 0, output: numOr(obj(n.tokens).output, 0) ?? 0 },
      note: str(n.note),
    }))
  const edges: MapEdge[] = list(d.edges)
    .filter((e) => str(e.from) && str(e.to) && str(e.kind))
    .map((e) => ({
      from: str(e.from),
      to: str(e.to),
      kind: str(e.kind),
      label: str(e.label),
      n: numOr(e.n, null),
      readers: strs(e.readers),
      source: sourceText(e.source),
    }))
  const workflows: MapWorkflow[] = list(d.workflows)
    .filter((w) => str(w.id))
    .map((w) => ({
      id: str(w.id),
      name: str(w.name) || str(w.id),
      status: str(w.status),
      box: str(w.box),
      atoms: str(w.atoms),
      checks: checks(w.checks),
      reads: strs(w.reads),
      out: strs(w.out),
      purpose: str(w.purpose),
      covers: strs(w.covers),
      method: str(w.method),
      stage: str(w.stage),
      cycle: numOr(w.cycle, null),
      later: str(w.later),
      revises: str(w.revises),
      awaitsRealRun: w.awaiting_real_run === true,
      unbuilt: w.unbuilt === true,
      stopped: w.stopped === true,
      notNeeded: w.not_needed === true,
      plans: strs(w.plans),
      files: list(w.files)
        .filter((f) => str(f.path))
        .map((f) => ({ path: str(f.path), size: numOr(f.size, null), t: str(f.t) })),
      given: strs(w.given),
    }))
  const groups: MapGroup[] = list(d.groups)
    .filter((g) => str(g.id) && str(g.workflow))
    .map((g) => ({ id: str(g.id), name: str(g.name) || str(g.workflow), workflow: str(g.workflow), holds: strs(g.holds) }))
  const st = obj(d.status)
  return {
    run: str(d.run),
    live: d.live === true,
    state: str(st.state),
    stateStatus: str(st.state_status),
    checks: checks(st.checks),
    nodes,
    edges,
    workflows,
    groups,
    notRecorded: strs(d.not_recorded),
  }
}

const enc = encodeURIComponent

/** GET the run's map. Throws when the route fails (the caller shows it); null when the answer is not a map. */
export async function fetchRunMap(dept: string, run?: string): Promise<RunMap | null> {
  return parseRunMap(await api.get<unknown>(`/api/map?dept=${enc(dept)}${run ? `&run=${enc(run)}` : ''}`))
}
