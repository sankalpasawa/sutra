/* The plan's parts in phases, on top of `planGroups` (phase.ts: one group per design document). A run that writes design documents has two phases the
 * parts really tell apart, "Design documents" (the PRD, the HLD, the LLD) and "The page" (what is built from them); the part's `doc` is the only thing
 * that says so. Nothing in a part names "research" or "finish", so no such phase is made up: a run with no design documents has one phase with no
 * heading. Pure. */
import type { PlanGroup } from './phase'

export interface PartPhase {
  /** `docs`, `page` or `all`. */
  key: 'docs' | 'page' | 'all'
  /** '' for the one unnamed phase of a run with no design documents. */
  label: string
  groups: PlanGroup[]
}

const PHASE_OF: Record<string, PartPhase['key']> = { prd: 'docs', hld: 'docs', lld: 'docs', site: 'page' }
const PHASE_LABEL: Record<PartPhase['key'], string> = { docs: 'Design documents', page: 'The page', all: '' }

export function partPhases(groups: readonly PlanGroup[]): PartPhase[] {
  if (groups.length === 0) return []
  if (groups.every((g) => g.key === null)) return [{ key: 'all', label: '', groups: [...groups] }]
  return (['docs', 'page'] as const)
    .map((key) => ({ key, label: PHASE_LABEL[key], groups: groups.filter((g) => g.key !== null && PHASE_OF[g.key] === key) }))
    .filter((p) => p.groups.length > 0)
}
