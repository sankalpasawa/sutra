// Types for config.mjs so src/__tests__/layout-rules.test.ts can read the allow-list under `tsc --noEmit`.
import type { LayoutConfig } from './rules.mjs'

declare const config: LayoutConfig & { hscrollers: { selector: string; reason: string }[] }
export default config
