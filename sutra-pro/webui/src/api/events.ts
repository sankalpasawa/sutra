import { EVENT_TYPES, LIVE } from './config'

export interface SutraEvent {
  type: string
  data: unknown
  seq?: number
}
type Handler = (event: SutraEvent) => void

/** Subscribe to the orchestrator's SSE invalidation stream (`GET /api/events`).
 *  Reads need no token (loopback), so EventSource — which can't set headers —
 *  works directly. The server names each frame `event: <type>`, so we register a
 *  listener per known type and forward it; EventSource auto-reconnects and resumes
 *  via Last-Event-ID. A no-op (returns immediately) when not in live mode, so the
 *  mock UI opens no connection.
 *
 *  `topics` filters server-side (the part of the event name before the dot). */
export function subscribeEvents(onEvent: Handler, topics?: string[]): () => void {
  if (!LIVE || typeof EventSource === 'undefined') return () => {}

  const qs = topics && topics.length > 0 ? `?topics=${encodeURIComponent(topics.join(','))}` : ''
  let es: EventSource
  try {
    es = new EventSource(`/api/events${qs}`)
  } catch {
    return () => {}
  }

  const listeners: Array<[string, (e: Event) => void]> = []
  for (const type of EVENT_TYPES) {
    const handler = (e: Event): void => {
      const message = e as MessageEvent
      let data: unknown = null
      try {
        data = message.data ? JSON.parse(message.data) : null
      } catch {
        data = message.data
      }
      onEvent({ type, data, seq: message.lastEventId ? Number(message.lastEventId) : undefined })
    }
    es.addEventListener(type, handler)
    listeners.push([type, handler])
  }

  return () => {
    for (const [type, handler] of listeners) es.removeEventListener(type, handler)
    es.close()
  }
}
