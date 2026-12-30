import { useSyncExternalStore } from 'react'
import { subscribeEvents } from '../api/events'

export interface FeedState<T> {
  /** loading: the first read is out; error: the first read failed. */
  status: 'loading' | 'ready' | 'error'
  rows: readonly T[]
  /** When the rows were read (epoch ms), 0 before. */
  at: number
  /** Why the first read failed. */
  error?: unknown
}

export interface Feed<T> {
  use: () => FeedState<T>
  /** Read again now. */
  reload: () => void
  /** Take rows out at once and read again. An answer that was already on its way may still hold them, so it is not used. */
  drop: (gone: (row: T) => boolean) => void
}

/** One list of the server for the whole page: read once however many parts of the page show it, and again on the frames of the stream that can
 *  change it. At most one read is in flight; a frame that arrives meanwhile earns one more, because that read may predate it. A failed read keeps
 *  the last rows. Once nothing shows it, it is empty again, so no old number stands there when the next part mounts. */
export function createFeed<T>({ read, events }: { read: () => Promise<readonly T[]>; events: readonly string[] }): Feed<T> {
  const EMPTY: FeedState<T> = { status: 'loading', rows: [], at: 0 }
  const kinds = new Set([...events, 'server.resync'])
  const topics = [...new Set([...kinds].map((k) => k.split('.')[0]!))]
  const listeners = new Set<() => void>()
  let state = EMPTY
  let stop: (() => void) | null = null
  let inflight = false
  let again = false
  let version = 0

  const set = (next: FeedState<T>): void => {
    state = next
    listeners.forEach((listener) => listener())
  }
  async function refresh(): Promise<void> {
    if (inflight) {
      again = true
      return
    }
    inflight = true
    const mine = version
    try {
      const rows = await read()
      if (listeners.size > 0 && mine === version) set({ status: 'ready', rows, at: Date.now() })
    } catch (error) {
      if (listeners.size > 0 && state.status === 'loading') set({ ...EMPTY, status: 'error', error })
    } finally {
      inflight = false
    }
    if (again) {
      again = false
      if (listeners.size > 0) void refresh()
    }
  }
  const reload = (): void => {
    if (state.status === 'error') set(EMPTY)
    void refresh()
  }
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    if (listeners.size === 1) {
      stop = subscribeEvents((e) => {
        if (kinds.has(e.type)) void refresh()
      }, topics)
      void refresh()
    }
    return () => {
      if (!listeners.delete(listener) || listeners.size > 0) return
      stop?.()
      stop = null
      again = false
      state = EMPTY
    }
  }
  const now = (): FeedState<T> => state
  return {
    use: () => useSyncExternalStore(subscribe, now, now),
    reload,
    drop: (gone) => {
      version += 1
      if (state.rows.some(gone)) set({ ...state, rows: state.rows.filter((r) => !gone(r)) })
      void refresh()
    },
  }
}
