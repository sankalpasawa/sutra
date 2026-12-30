import type { ProjectSnapshot } from '../../api/project'

export interface Neighbour {
  id: string
  sub: string
}
/** The teams whose steps stand right before and right after the steps of one team in the plan that they share. */
export function neighbours(plan: ProjectSnapshot, team: string): Neighbour[] {
  const steps = (plan.caps as { plan?: Array<{ ref?: unknown; dept?: unknown }> } | undefined)?.plan
  const deptOf = new Map((Array.isArray(steps) ? steps : []).map((s) => [String(s?.ref ?? ''), typeof s?.dept === 'string' ? s.dept : '']))
  const teamOf = new Map(plan.nodes.map((n) => [n.id, deptOf.get(n.plan_ref ?? '') ?? '']))
  const before = new Set<string>(), after = new Set<string>()
  for (const e of plan.edges) {
    if (e.kind !== 'depends_on') continue
    const from = teamOf.get(e.from) ?? '', to = teamOf.get(e.to) ?? ''
    if (to === team && from && from !== team) before.add(from)
    if (from === team && to && to !== team) after.add(to)
  }
  return [...[...before].map((id) => ({ id, sub: 'this team goes on from its work' })), ...[...after].filter((id) => !before.has(id)).map((id) => ({ id, sub: 'goes on from this team’s work' }))]
}
