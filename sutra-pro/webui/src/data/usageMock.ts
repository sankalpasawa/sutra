/** Sample usage + connectors data for the Logs screen's Usage tab in vite dev and tests ONLY
 *  (LIVE is false). The served app never reads this: it shows the real report, or an honest
 *  empty/error state. Wire-shaped and run through the same mappers (api/logs.ts). */
import { mapConnectors, mapUsage } from '../api/logs'
import type { ConnectorsStatus, UsagePeriod, UsageReport } from '../api/logs'

const DAYS = ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']

/** The number of days a period spans, for scaling the sample so each period reads differently. */
const SPAN: Record<UsagePeriod, number> = { today: 1, '7d': 7, '30d': 30, all: 42 }

export function mockUsage(period: UsagePeriod, includeStub: boolean): UsageReport {
  const span = SPAN[period]
  const days = DAYS.slice(-Math.min(span, DAYS.length)).map((key, i) => ({
    key,
    calls: 40 + i * 9,
    usd: Number((0.6 + i * 0.22).toFixed(4)),
    tokens_in: 120000 + i * 24000,
    tokens_out: 28000 + i * 5200,
  }))
  const totalCalls = days.reduce((n, d) => n + d.calls, 0) + (includeStub ? 12 : 0)
  return mapUsage({
    period,
    since: period === 'all' ? null : `${DAYS[DAYS.length - Math.min(span, DAYS.length)]}T00:00:00Z`,
    include_stub: includeStub,
    totals: {
      calls: totalCalls,
      usd: Number(days.reduce((n, d) => n + d.usd, 0).toFixed(4)),
      tokens_in: days.reduce((n, d) => n + d.tokens_in, 0),
      tokens_out: days.reduce((n, d) => n + d.tokens_out, 0),
    },
    providers: [
      { key: 'claude', calls: Math.round(totalCalls * 0.7), usd: 4.82, tokens_in: 980000, tokens_out: 210000, usd_basis: ['rate_card'], billing: ['subscription'], notional: true },
      { key: 'codex', calls: Math.round(totalCalls * 0.3), usd: null, tokens_in: 410000, tokens_out: 96000, usd_basis: [], billing: ['subscription'], notional: false },
      ...(includeStub ? [{ key: 'stub', calls: 12, usd: 0, tokens_in: 0, tokens_out: 0, usd_basis: ['none'], billing: [], notional: false }] : []),
    ],
    days,
    teams: [
      { key: 'growth', name: 'Growth', calls: Math.round(totalCalls * 0.55), usd: 3.1, tokens_in: 720000, tokens_out: 150000 },
      { key: 'shop', name: 'Online Shop', calls: Math.round(totalCalls * 0.45), usd: 1.72, tokens_in: 410000, tokens_out: 96000 },
    ],
    functions: [
      { dept: 'growth', name: 'Growth', fn: 'adaptation', calls: 60, usd: 2.1, tokens_in: 480000, tokens_out: 92000 },
      { dept: 'growth', name: 'Growth', fn: 'audit', calls: 24, usd: 1.0, tokens_in: 240000, tokens_out: 58000 },
      { dept: 'shop', name: 'Online Shop', fn: 'identity', calls: 18, usd: 0.72, tokens_in: 180000, tokens_out: 40000 },
    ],
    purposes: [
      { key: 'agent_turn', calls: 72, usd: 3.4, tokens_in: 820000, tokens_out: 170000 },
      { key: 'plan', calls: 14, usd: 0.9, tokens_in: 210000, tokens_out: 48000 },
      { key: 'judge', calls: 11, usd: 0.52, tokens_in: 140000, tokens_out: 32000 },
    ],
    atoms: [
      { atom_id: 'j2-20261203:W-1.a2', dept: 'growth', fn: 'adaptation', node_id: 'growth.adaptation', calls: 9, usd: 0.84, tokens_in: 190000, tokens_out: 42000, team_href: '/d/growth/?tab=workflows', node_href: '/?pane=graph&node=growth.adaptation' },
      { atom_id: 'j2-20261203:W-1.a3', dept: 'growth', fn: 'audit', node_id: 'growth.audit', calls: 6, usd: 0.51, tokens_in: 120000, tokens_out: 30000, team_href: '/d/growth/?tab=audit', node_href: null },
    ],
  })
}

export const mockConnectors: ConnectorsStatus = mapConnectors({
  mode: 'auto',
  policy: { version: 3, source: 'default', error: null },
  providers: [
    {
      name: 'claude',
      installed: true,
      signed_in: true,
      billing: 'subscription',
      plan_label: 'Claude Max',
      detail: 'Signed in with a subscription.',
      health: { state: 'ok', until: null, reason: null },
      quota: {
        status: 'ok',
        window: 'five_hour',
        used: 0.42,
        resets_at: Math.floor(Date.now() / 1000) + 2 * 3600,
        source: 'rollout',
        windows: [
          { key: 'five_hour', label: '5-hour', used: 0.42, resets_at: Math.floor(Date.now() / 1000) + 2 * 3600 },
          { key: 'seven_day', label: 'Weekly', used: 0.18, resets_at: Math.floor(Date.now() / 1000) + 4 * 86400 },
        ],
      },
      today: { calls: 86, tokens: 1190000, usd: 4.82 },
    },
    {
      name: 'codex',
      installed: true,
      signed_in: true,
      billing: 'subscription',
      plan_label: 'ChatGPT Plus',
      detail: 'Signed in with a subscription.',
      health: { state: 'cooldown', until: Math.floor(Date.now() / 1000) + 600, reason: 'rate limited; cooling down' },
      quota: { status: 'warning', window: '120_min', used: 0.86, resets_at: Math.floor(Date.now() / 1000) + 600, source: 'rate_limit_event', windows: [{ key: '120_min', label: '2-hour', used: 0.86, resets_at: Math.floor(Date.now() / 1000) + 600 }] },
      today: { calls: 37, tokens: 506000, usd: null },
    },
  ],
})
