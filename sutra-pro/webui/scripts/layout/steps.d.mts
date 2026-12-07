// Types for steps.mjs so src/__tests__/layout-steps.test.ts can import it under `tsc --noEmit`.

export type Target =
  | string
  | { role: string; name: string; within?: string; nth?: number; contains?: boolean; at?: { x: number; y: number } }
  | { text: string; within?: string; nth?: number; at?: { x: number; y: number } }

export type Step = ({ click: Target } | { hover: Target } | { type: { into: Target; text: string } } | { wait: number }) & { unless?: string }

export interface Assertion {
  name: string
  /** A JavaScript expression evaluated in the page; it may read `ctx` ({ theme, width, state }) and passes when it is `true` (a string is the failure's detail). */
  expr: string
}

export interface Interaction {
  name: string
  route: string
  /** The fixture states it runs in; absent means both. */
  states?: string[]
  /** localStorage entries set before the app boots (the Start style). */
  storage?: Record<string, string>
  /** Scope files (src/test/fixtures/layout-scopes/<name>.json), merged in order: the only place a write is allowed, for this page alone. */
  scopes?: string[]
  steps: Step[]
  /** Assertions evaluated on the opened page, after the steps. */
  assertions?: Assertion[]
}

export interface PageSpec {
  label: string
  route: string
  storage: Record<string, string>
  scopes: string[]
  steps: Step[]
  assertions: Assertion[]
  after: Assertion[]
}

export const STEP_KINDS: string[]
export const WRITE_METHODS: string[]
export function writeKey(method: string, url: string): string
export function validateScope(scope: unknown, name?: string): string[]
export function unmadeWrites(
  keys: Iterable<string>,
  allowed: { method: string; url: string }[],
): { rule: string; selector: string; detail: string; severity: string }[]
export function roleSelector(role: string): string
export function validateSteps(steps: unknown): string[]
export function describeStep(step: Step): string
export function targetOf(step: Step): Target
export function assertionExpression(expr: string, ctx: Record<string, unknown>): string
export function assertionDetail(value: unknown): string | null
export function pagesOf(
  cfg: { routes: string[]; emptyRoutes: string[]; interactions?: Interaction[]; assertions?: Record<string, Assertion[]> },
  opts: { state: string; live?: boolean; pinned?: string[] | null; only?: string | null },
): PageSpec[]
