import { EVENT_TYPES } from './config'

export interface SutraEvent {
  type: string
  data: unknown
  seq?: number
}
type Handler = (event: SutraEvent) => void

interface Subscriber {
  onEvent: Handler
  /** The topics this subscriber asked for (the part of an event type before the dot); null = every topic. */
  topics: ReadonlySet<string> | null
}

/** How long the shared connection stays open after the last subscriber leaves. A route change unmounts one screen and mounts the
 *  next within the same tick or two; without the grace the stream would drop and reopen (and miss frames) on every navigation. */
const GRACE_MS = 1000

/** The one connection of this document, the subscribers on it (insertion order = delivery order) and the pending close. */
let shared: EventSource | null = null
let listeners: Array<[string, (e: Event) => void]> = []
const subscribers = new Set<Subscriber>()
let closeTimer: ReturnType<typeof setTimeout> | null = null

/** `chat.message` -> `chat`; a type without a dot is its own topic (sutra_app/orchestrator/events.py `topic_of`). */
function topicOf(type: string): string {
  return type.split('.', 1)[0]
}

/** The server's `topic_matches`: no topics = everything, and `server.*` always passes. */
function wants(sub: Subscriber, type: string): boolean {
  if (sub.topics === null) return true
  const topic = topicOf(type)
  return topic === 'server' || sub.topics.has(topic)
}

function parseFrame(type: string, message: MessageEvent): SutraEvent {
  let data: unknown = null
  try {
    data = message.data ? JSON.parse(message.data) : null
  } catch {
    data = message.data
  }
  return { type, data, seq: message.lastEventId ? Number(message.lastEventId) : undefined }
}

/** Hand one frame to every subscriber that wants it. Iterates a copy (a handler may unsubscribe, or subscribe, while it runs): a
 *  subscriber added meanwhile does not get this frame, one removed meanwhile does not get it either, and a handler that throws is
 *  reported and never starves the ones after it. */
function deliver(type: string, message: MessageEvent): void {
  for (const sub of [...subscribers]) {
    if (!subscribers.has(sub) || !wants(sub, type)) continue
    try {
      sub.onEvent(parseFrame(type, message))
    } catch (err) {
      console.error(`events: a subscriber threw on ${type}`, err)
    }
  }
}

function open(): boolean {
  if (shared) return true
  if (typeof EventSource === 'undefined') return false
  let es: EventSource
  try {
    // No `topics` query: the server then sends every topic and each subscriber filters for itself, so one connection serves them all.
    es = new EventSource('/api/events')
  } catch {
    return false
  }
  listeners = EVENT_TYPES.map((type): [string, (e: Event) => void] => [type, (e) => deliver(type, e as MessageEvent)])
  for (const [type, handler] of listeners) es.addEventListener(type, handler)
  shared = es
  return true
}

function close(): void {
  if (closeTimer !== null) clearTimeout(closeTimer)
  closeTimer = null
  if (!shared) return
  for (const [type, handler] of listeners) shared.removeEventListener(type, handler)
  shared.close()
  shared = null
  listeners = []
}

/** Subscribe to the orchestrator's SSE invalidation stream (`GET /api/events`).
 *  Reads need no token (loopback), so EventSource — which can't set headers —
 *  works directly. The server names each frame `event: <type>`, so we register a
 *  listener per known type and forward it; EventSource auto-reconnects and resumes
 *  via Last-Event-ID. A no-op (returns immediately) where there is no EventSource
 *  (a test environment without one).
 *
 *  Every subscriber of the document shares ONE EventSource: a browser allows six HTTP/1.1 connections per host and an open stream
 *  pins one for the life of the page, so a stream per hook left no connection for an ordinary GET and the screen looked hung. The
 *  connection opens with the first subscriber and closes a second after the last one leaves.
 *
 *  `topics` filters client-side with the server's rule (the part of the event name before the dot; `server.*` always passes). */
export function subscribeEvents(onEvent: Handler, topics?: string[]): () => void {
  if (!open()) return () => {}
  if (closeTimer !== null) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
  const sub: Subscriber = { onEvent, topics: topics && topics.length > 0 ? new Set(topics) : null }
  subscribers.add(sub)

  return () => {
    if (!subscribers.delete(sub)) return
    if (subscribers.size === 0 && closeTimer === null) closeTimer = setTimeout(close, GRACE_MS)
  }
}

/** Close the shared connection now and forget every subscriber. For the test setup only (src/test/setup.ts): one test's stream must never
 *  leak into the next, where it would be reused instead of opened. */
export function resetSharedStream(): void {
  subscribers.clear()
  close()
}
