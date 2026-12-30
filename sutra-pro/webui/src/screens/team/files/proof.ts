import type { State } from '../../../components/ui/Mark'
import { awaits, flowsIn, isMade } from '../map/nest'
import type { Nest, NestNode } from '../map/nest'
import { capital, several } from '../../../lib/words'

/** What the checks say about a file: its state, and the sentence. */
export interface Proof {
  state: State
  words: string
}

/** The workflows that wrote a file and still count. */
export const makersOf = (nest: Nest | null, path: string): NestNode[] =>
  nest ? flowsIn(nest.root).filter((n) => n.state !== 'off' && n.flow?.files.some((f) => f.path === path)) : []

/** Whether the checks of the workflows that made a file passed; null while none has run. */
export function proofOf(makers: readonly NestNode[]): Proof | null {
  const ran = (n: NestNode): number => n.flow?.checks.run ?? 0, passed = (n: NestNode): number => n.flow?.checks.passed ?? 0
  const all = makers.reduce((sum, n) => sum + ran(n), 0), bad = makers.filter((n) => n.state === 'bad')
  const failed = bad.reduce((sum, n) => sum + ran(n) - passed(n), 0)
  if (bad.length > 0) return { state: 'bad', words: failed > 0 ? `${failed} of ${several(all, 'check')} failed` : 'It did not pass its checks' }
  if (all === 0) return null
  if (makers.every((n) => n.state === 'done')) return { state: 'done', words: 'Its checks passed' }
  if (makers.every(isMade)) return { state: 'next', words: capital(makers.find(awaits)!.says!) }
  return { state: 'live', words: `${makers.reduce((sum, n) => sum + passed(n), 0)} of ${several(all, 'check')} passed so far` }
}
