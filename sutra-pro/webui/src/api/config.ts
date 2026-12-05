import { isDevBoot, readBoot } from '../boot'

export const BOOT = readBoot()

/** Live mode: ON when the real server injected a non-dev boot token (i.e. the app
 *  is served by FastAPI), or forced in dev with `VITE_SUTRA_LIVE=1`. OFF → the UI
 *  runs entirely on mock data and opens no network, so it works with no backend.
 *  This is the single flip point for all live wiring. */
export const LIVE: boolean = import.meta.env.VITE_SUTRA_LIVE === '1' || !isDevBoot(BOOT)

/** The SSE event type names the orchestrator emits (sutra_app/orchestrator). The
 *  stream at /api/events is an invalidation feed — the client refetches on these. */
export const EVENT_TYPES = [
  'server.hello',
  'server.resync',
  'project.created',
  'project.updated',
  'project.message',
  'node.updated',
  'task.updated',
  'atom.updated',
  'graph.updated',
  'chart.changed',
  'chart.approval',
  'chat.message',
  'chat.choice',
  'chat.archived',
  'chat.live',
  'chat.partial',
  'needs_you.changed',
  'agent.session',
  'usage.recorded',
  'connector.health',
] as const

export type SutraEventType = (typeof EVENT_TYPES)[number]
