import { useCallback, useEffect, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { countOf, itemsOf, offer as offerOf, plan, titleFor, windowActive } from '../api/notify'
import type { NotifyItem, NotifyRef, NotifyState } from '../api/notify'
import type { HeadsUpRow, NeedsYouItem } from '../api/attention'

/** The tab-title count and one desktop notice per new thing that needs the owner (old
 *  chat_attention.js wired into Home). The pure decision logic lives in api/notify.ts; this hook
 *  owns the browser bits — the document title, the Notification API, localStorage dedupe across
 *  tabs, and the re-arm timer for a key that is not yet due.
 *
 *  Quiet hours and the hourly cap come from `prefs`; a finished notice obeys both, a question /
 *  approval / problem obeys quiet hours only. Notices are never shown while the tab is focused, so
 *  the owner looking at Attention is never pinged. A no-op in vite dev / tests (!LIVE). */
const DECLINED_KEY = 'sutra:notify'
const NOTIFIED_KEY = 'sutra:notified'
const NUDGES_KEY = 'sutra:nudges'
const MAX_NOTIFIED = 200
const MAX_NUDGES = 50

export interface NotifyPrefs {
  quiet?: { start: string; end: string } | null
  nudges?: number | null
}

export interface UseNotifications {
  /** whether to offer to turn notices on (something waits, the browser has not asked, not declined). */
  shouldOffer: boolean
  /** ask the browser for permission (from the offer's button — a click, never on load). */
  enable: () => void
  /** "No thanks": remember it, so the offer does not come back. */
  decline: () => void
}

function readList(key: string): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}
function readNums(key: string): number[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(list) ? list.filter((n): n is number => Number.isFinite(n)) : []
  } catch {
    return []
  }
}

/** @param onOpen what to show when the owner clicks a notice (its NotifyRef). */
export function useNotifications(
  needs: NeedsYouItem[],
  heads: HeadsUpRow[],
  seen: Set<string>,
  prefs: NotifyPrefs,
  onOpen: (ref: NotifyRef) => void,
): UseNotifications {
  const stateRef = useRef<NotifyState | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openRef = useRef(onOpen)
  openRef.current = onOpen
  const [shouldOffer, setShouldOffer] = useState(false)

  const permission = (): string =>
    LIVE && typeof Notification !== 'undefined' && typeof Notification.permission === 'string' ? Notification.permission : 'unsupported'
  const declined = (): boolean => {
    try {
      return localStorage.getItem(DECLINED_KEY) === 'off'
    } catch {
      return false
    }
  }

  // once per key across this browser's tabs
  const claim = useCallback((key: string): boolean => {
    const list = readList(NOTIFIED_KEY)
    if (list.includes(key)) return false
    try {
      localStorage.setItem(NOTIFIED_KEY, JSON.stringify(list.concat([key]).slice(-MAX_NOTIFIED)))
    } catch {
      /* storage may be blocked */
    }
    return true
  }, [])

  const fire = useCallback(
    (item: NotifyItem): boolean => {
      if (typeof Notification === 'undefined' || !claim(item.key)) return false
      try {
        const n = new Notification(item.title, { body: item.body, tag: `sutra-${item.key}` })
        n.onclick = () => {
          try {
            window.focus()
          } catch {
            /* nothing to focus */
          }
          openRef.current(item.ref)
          n.close?.()
        }
        return true
      } catch {
        return false
      }
    },
    [claim],
  )

  const seenKey = Array.from(seen).sort().join(',')

  useEffect(() => {
    if (!LIVE) return
    const seenMarks: Record<string, boolean> = {}
    for (const id of seen) seenMarks[id] = true
    const items = itemsOf(needs, heads, seenMarks, { finished: true })

    // the tab title carries the count of questions/approvals/problems (never finished notices)
    const prevTitle = document.title
    document.title = titleFor(prevTitle, countOf(items))

    const now = Date.now()
    const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true
    const quiet = isQuiet(prefs.quiet, new Date(now))
    const out = plan(stateRef.current, items, {
      now,
      focused,
      permission: permission(),
      quiet,
      nudgesPerHour: prefs.nudges ?? null,
      history: readNums(NUDGES_KEY),
    })
    stateRef.current = out.state

    const announced = out.notify.filter(fire)
    // a finished ping nobody saw does not spend the hour's budget
    const isFin = (i: NotifyItem): boolean => i.key.startsWith('f:')
    const unspent = out.notify.filter(isFin).length - announced.filter(isFin).length
    if (unspent > 0) out.history.splice(out.history.length - unspent, unspent)
    if (out.notify.some(isFin)) {
      try {
        localStorage.setItem(NUDGES_KEY, JSON.stringify(out.history.slice(-MAX_NUDGES)))
      } catch {
        /* storage may be blocked */
      }
    }

    // re-arm for a key that is seen but not yet due (20s after first sight)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = out.wakeIn === null ? null : setTimeout(() => setTick((t) => t + 1), out.wakeIn + 50)

    setShouldOffer(offerOf(items.filter((i) => !isFin(i)), permission(), declined()))

    return () => {
      document.title = prevTitle
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needs, heads, seenKey, prefs.quiet, prefs.nudges, fire])

  // a bare counter the re-arm timer bumps so the effect re-runs when the next key falls due
  const [, setTick] = useState(0)

  const enable = useCallback(() => {
    if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') return
    try {
      void Promise.resolve(Notification.requestPermission()).then(() => setTick((t) => t + 1))
    } catch {
      /* some browsers throw on the sync form */
    }
  }, [])

  const decline = useCallback(() => {
    try {
      localStorage.setItem(DECLINED_KEY, 'off')
    } catch {
      /* storage may be blocked: the offer comes back next load */
    }
    setShouldOffer(false)
  }, [])

  return { shouldOffer, enable, decline }
}

const isQuiet = (quiet: NotifyPrefs['quiet'], at: Date): boolean => windowActive(quiet ?? null, at)
