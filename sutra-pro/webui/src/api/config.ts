import { readBoot } from '../boot'

export const BOOT = readBoot()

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
