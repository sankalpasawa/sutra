/** Client-side mock data for Settings, the last screen whose mock the mock-elimination work has not yet removed (M5 and M6 delete it).
 *  Test and vite-dev only: the served app never reads it. */
import type { AppInfo, ProviderStatus, Usage } from '../api/types'

/* ---- settings & logs mocks (shown until the app is served by the backend) ---- */

export const mockProviders: ProviderStatus[] = [
  {
    name: 'claude',
    installed: true,
    version: '2.1.308',
    signedIn: true,
    method: 'subscription',
    detail: 'Signed in',
    health: { state: 'ok' },
    today: { calls: 128, tokens: 184000, usd: 2.14 },
  },
  {
    name: 'codex',
    installed: true,
    version: '0.146.0',
    signedIn: true,
    method: 'ChatGPT',
    detail: 'Signed in with ChatGPT',
    health: { state: 'ok' },
    today: { calls: 12, tokens: 9400, usd: 0 },
  },
]

export const mockUsage: Usage = {
  totals: { calls: 140, usd: 2.14, tokensIn: 150200, tokensOut: 42800 },
  rows: [
    { provider: 'claude', model: 'sonnet', usd: 0.21, tokensIn: 12400, tokensOut: 3200, seconds: 8.4, how: 'live', ok: true },
    { provider: 'claude', model: 'sonnet', usd: 0.18, tokensIn: 9800, tokensOut: 2600, seconds: 6.1, how: 'live', ok: true },
    { provider: 'codex', model: 'gpt-5.6-luna', usd: 0, tokensIn: 2100, tokensOut: 540, seconds: 3.2, how: 'live', ok: true },
  ],
}

export const mockAppInfo: AppInfo = {
  version: '0.9.0',
  schema: 11,
  dataDir: '~/.sutra-pro',
  connector: 'auto',
  engine: 'process',
  offline: false,
}
