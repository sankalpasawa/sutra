// Types for config.mjs so src/__tests__/layout-rules.test.ts can read the allow-list under `tsc --noEmit`.
import type { LayoutConfig } from './rules.mjs'
import type { Assertion, Interaction } from './steps.mjs'

declare const config: LayoutConfig & {
  hscrollers: { selector: string; reason: string }[]
  fieldBoxes: string[]
  controls: string
  routes: string[]
  emptyRoutes: string[]
  scopeDir: string
  states: Record<string, string[]>
  interactions: Interaction[]
  assertions: Record<string, Assertion[]>
}
export default config
