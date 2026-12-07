// Types for fixture-server.mjs so src/__tests__/layout-fixture-server.test.ts can import it under `tsc --noEmit`.

export const BOOT_MARKER: string
export const DEFAULT_BOOT: { page: string; token: string; version: string }

export interface FixtureLog {
  writes: { method: string; url: string }[]
  unmapped: { method: string; url: string }[]
  /** The writes a scope allowed: what the page sent (parsed when it was JSON). */
  allowed: { method: string; url: string; body: unknown }[]
}

/** The writes a page may make and the reads that differ there (steps.mjs validateScope). */
export interface Scope {
  writes: Map<string, { status: number; body: unknown }>
  reads: Map<string, unknown>
}

export interface FixtureServer {
  url: string
  port: number
  fixturesMissing: boolean
  fixtureCount: number
  takeLog(): FixtureLog
  /** Allow the writes and answer the reads of `next` until it is called again; null is the read-only server. */
  scope(next: Scope | null): void
  close(): Promise<void>
}

export function loadScope(dir: string, names: string[]): Scope
export function scopedRead(reads: Map<string, unknown>, url: string): unknown

export function loadFixtures(dir: string | undefined | null | (string | undefined | null)[]): Map<string, unknown> | null
export function injectBoot(html: string, boot?: { page: string; token: string; version: string }): string
export function startFixtureServer(options: {
  distDir: string
  fixturesDir?: string | string[]
  port?: number
  boot?: { page: string; token: string; version: string }
}): Promise<FixtureServer>
