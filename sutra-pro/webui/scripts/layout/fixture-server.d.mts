// Types for fixture-server.mjs so src/__tests__/layout-fixture-server.test.ts can import it under `tsc --noEmit`.

export const BOOT_MARKER: string
export const DEFAULT_BOOT: { page: string; token: string; version: string }

export interface FixtureLog {
  writes: { method: string; url: string }[]
  unmapped: { method: string; url: string }[]
}

export interface FixtureServer {
  url: string
  port: number
  fixturesMissing: boolean
  fixtureCount: number
  takeLog(): FixtureLog
  close(): Promise<void>
}

export function loadFixtures(dir: string | undefined | null | (string | undefined | null)[]): Map<string, unknown> | null
export function injectBoot(html: string, boot?: { page: string; token: string; version: string }): string
export function startFixtureServer(options: {
  distDir: string
  fixturesDir?: string | string[]
  port?: number
  boot?: { page: string; token: string; version: string }
}): Promise<FixtureServer>
