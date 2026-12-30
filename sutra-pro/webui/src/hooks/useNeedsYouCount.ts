import { useSyncExternalStore } from 'react'
import { subscribeEvents } from '../api/events'
import { fetchAttention } from '../api/live'

interface NeedsYouDeps {
  /** How many open questions and approvals there are now (GET /api/needs-you). */
  read: () => Promise<number>
  /** Calls `onChange` on every event that can change that number; returns the way to stop. */
  watch: (onChange: () => void) => () => void
}

interface NeedsYouStore {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => number
  /** Somebody else has just read the list. */
  tell: (count: number) => void
}

/** The stream frames that change the count: the open list itself, a chat message (an answer clears a question, a reply can raise
 *  one) and a resync (frames may have been missed). */
const NEEDS_YOU_EVENTS: ReadonlySet<string> = new Set(['needs_you.changed', 'chat.message', 'server.resync'])
const NEEDS_YOU_TOPICS = ['needs_you', 'chat', 'server']

/** One count for the whole page: GET /api/needs-you, read once however many parts of the page show it, and read again on the
 *  stream frames above, like useTeamList. At most one read is in flight (a frame that arrives meanwhile earns one more read when it
 *  ends, because that read may predate it). A failed read keeps the last number. The count is 0 until the first read ends and again
 *  once nothing shows it, never a sample number. */
function createNeedsYouStore(deps: NeedsYouDeps): NeedsYouStore {
  const listeners = new Set<() => void>()
  let stop: (() => void) | null = null
  let count = 0
  let inflight = false
  let again = false

  const set = (next: number): void => {
    if (next === count) return
    count = next
    listeners.forEach((listener) => listener())
  }

  async function refresh(): Promise<void> {
    if (inflight) {
      again = true
      return
    }
    inflight = true
    try {
      const next = await deps.read()
      if (listeners.size > 0) set(next) // nobody shows it any more: the number would be stale when the next one mounts
    } catch {
      /* the last number stays */
    } finally {
      inflight = false
    }
    if (again) {
      again = false
      if (listeners.size > 0) void refresh()
    }
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    if (listeners.size === 1) {
      stop = deps.watch(() => void refresh())
      void refresh()
    }
    return () => {
      if (!listeners.delete(listener) || listeners.size > 0) return
      stop?.()
      stop = null
      again = false
      count = 0
    }
  }

  return { subscribe, getSnapshot: () => count, tell: (next) => void (listeners.size > 0 && set(next)) }
}

const needsYouStore = createNeedsYouStore({
  read: async () => (await fetchAttention()).length,
  watch: (onChange) =>
    subscribeEvents((e) => {
      if (NEEDS_YOU_EVENTS.has(e.type)) onChange()
    }, NEEDS_YOU_TOPICS),
})

/** Attention reads the whole list; its length is the count, so the sidebar and the page never say two numbers. */
export const tellNeedsYou = (count: number): void => needsYouStore.tell(count)

/** The live count for the attention badge (sidebar, project header): how many rows GET /api/needs-you holds, kept current from the
 *  event stream. 0 until an agent run raises something, never a hardcoded number. */
export function useNeedsYouCount(): number {
  return useSyncExternalStore(needsYouStore.subscribe, needsYouStore.getSnapshot, needsYouStore.getSnapshot)
}
