/** Every read the Settings screen makes, answered with the wire fixtures of ./settings (exact `GET <url>` keys, as the live harness
 *  matches them). `over` replaces or adds a route. Test-only. */
import type { RouteTable } from '../liveHarness'
import {
  wireAttention,
  wireConnectors,
  wireEngineSettings,
  wireLimits,
  wireModels,
  wireNotes,
  wirePolicy,
  wireRecurring,
  wireTeams,
  wireUpdateSetting,
  wireWorkdir,
} from './settings'
import { DOCTOR_OK, opsInfo } from './atomLog'
import { SANDBOX_MAC } from './sandbox'
import { usageWire } from './usage'

export const USAGE_WIRE = {
  rows: [
    { at: '2026-12-04T09:12:00Z', dept_id: 'growth', purpose: 'agent_turn', provider: 'claude', model: 'sonnet', usd: 0.21, tokens_in: 12400, tokens_out: 3200, seconds: 8.4, how: 'live', ok: true },
    { at: '2026-12-04T09:15:00Z', dept_id: null, purpose: 'chat_plan', provider: 'codex', model: 'gpt-5.6-luna', usd: 0, tokens_in: 2100, tokens_out: 540, seconds: 3.2, how: 'live', ok: true },
  ],
  totals: { calls: 140, usd: 2.14, tokens_in: 150200, tokens_out: 42800 },
}

const wireSetup = { ready: true, ready_providers: ['claude'], providers: { claude: { label: 'Claude Code', installed: true, signed_in: true, detail: 'signed in', path: '~/.local/bin/claude', can_install: true, how: 'The installer from claude.ai, run once', blocker: '', job: null }, codex: { label: 'Codex', installed: false, signed_in: false, detail: '', path: null, can_install: false, how: 'npm', blocker: 'Codex installs through npm, and npm (Node.js) is not on this computer. Claude Code needs nothing else.', job: null } } }

export function settingsRoutes(over: RouteTable = {}): RouteTable {
  return {
    'GET /api/connectors/status': { mode: 'live', providers: wireConnectors },
    'GET /api/connectors/setup?refresh=true': wireSetup, // the Set-up-a-model group (D685): a model is ready
    'GET /api/connectors/policy': wirePolicy,
    'GET /api/connectors/models': { models: wireModels },
    'GET /api/connectors/workdir': wireWorkdir,
    'GET /api/teams/folders': [{ team_id: 'pulse', name: 'Pulse', path: '~/Sutra Projects/pulse', access: 'edit', usable: true }],
    'GET /api/limits': wireLimits,
    'GET /api/ops/attention': wireAttention,
    'GET /api/recurring': wireRecurring,
    'GET /api/departments': wireTeams,
    'GET /api/needs-you': [],
    'GET /api/notes': wireNotes,
    'GET /api/engine/settings': wireEngineSettings(''),
    'GET /api/engine/sandbox': SANDBOX_MAC, // the Engine group's live Sandbox card (D571)
    'GET /api/ops/update-setting': wireUpdateSetting,
    'GET /api/ops/backup': { last: null },
    'GET /api/ops/doctor': DOCTOR_OK, // the index at the left marks Health
    'GET /api/ops/info': opsInfo(0, 0),
    'GET /api/ops/usage?period=month&include_stub=0': usageWire('month', false),
    'GET /api/usage?include_stub=0&newest=true&limit=50': USAGE_WIRE,
    'GET /api/health': { version: '0.9.0', schema: 11 },
    'GET /api/config': { data_dir: '~/.sutra-pro', connector: 'auto', engine: 'process', offline: false },
    ...over,
  }
}
