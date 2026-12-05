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
