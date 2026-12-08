// Types for the part of cdp.mjs that src/__tests__/layout-tabs.test.ts imports under `tsc --noEmit`.

export interface ProtocolSession {
  send(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<any>
  on(event: string, fn: (params: any) => void): () => void
  once(event: string, timeoutMs?: number): Promise<any>
  close(): void
}

export function connectBrowser(port: number): Promise<ProtocolSession>
export function pageWsUrl(port: number, targetId: string): string
export function withFreshTab<Tab extends { close(): void }, Result>(
  browser: Pick<ProtocolSession, 'send' | 'on'>,
  openTab: (targetId: string) => Promise<Tab>,
  fn: (tab: Tab) => Promise<Result>,
  options?: { destroyedWithinMs?: number },
): Promise<Result>

export interface ChromeStart {
  /** how long Chrome gets to open its debugging port, per launch */
  portWaitMs: number
  /** how long it gets to show its first page once the port is open, per launch */
  pageWaitMs: number
  pollMs: number
  /** how many times a start that does not come up is tried in all */
  launches: number
}
export const CHROME_START: Readonly<ChromeStart>

/** What a launch uses of the machine; the test gives a Chrome that is slow, one that never comes up and one that exits. */
export interface ChromeChild {
  on(event: 'exit', fn: () => void): unknown
  kill(signal?: string): unknown
}
export interface ChromeDeps {
  spawn(chromePath: string, args: string[]): ChromeChild
  sleep(ms: number): Promise<void>
  now(): number
  fetchJson(url: string): Promise<{ type: string; webSocketDebuggerUrl?: string }[]>
}
export function launchChrome(
  chromePath: string,
  options?: { noSandbox?: boolean; start?: ChromeStart },
  deps?: Partial<ChromeDeps>,
): Promise<{ port: number; wsUrl: string; close(): Promise<void> }>
