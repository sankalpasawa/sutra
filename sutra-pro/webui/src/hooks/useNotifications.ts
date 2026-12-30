import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchNotifyPrefs, itemsOf, MIN_MS, offer as offerOf, plan, quietLeft } from '../api/notify'
import type { NotifyItem, NotifyRef, NotifyState } from '../api/notify'
import type { AttentionData } from './useAttention'

/** One notice on the desktop per new thing that needs the owner. What to announce, and when, is decided by the pure rules in api/notify.ts; here are
 *  the parts of the browser: the Notification API, the timer for a notice that is due later, and the list of what this browser has told, which
 *  every window of it shares. */
const DECLINED_KEY = 'sutra:notify'
const NOTIFIED_KEY = 'sutra:notified'
const NUDGES_KEY = 'sutra:nudges'
const MAX_NOTIFIED = 200
const MAX_NUDGES = 50
/** A window in the background waits this much longer, so one that is in front says first that the owner has seen it. */
const BEHIND_MS = 1000
/** In quiet hours the owner's choices are read again this often: they may have changed, and a computer that slept has a late clock. */
const LOOK_MS = 15 * 60_000

const permission = (): string => (typeof Notification !== 'undefined' && typeof Notification.permission === 'string' ? Notification.permission : 'unsupported')

function readList<T>(key: string, fits: (v: unknown) => v is T): T[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(list) ? list.filter(fits) : []
  } catch {
    return []
  }
}
function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* no store: it holds until the page is loaded again */
  }
}
const isText = (v: unknown): v is string => typeof v === 'string'
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isFinished = (i: NotifyItem): boolean => i.ref.kind === 'finished'

/** True for the first window that asks for this key, once. */
function claim(key: string): boolean {
  const told = readList(NOTIFIED_KEY, isText)
  if (told.includes(key)) return false
  keep(NOTIFIED_KEY, JSON.stringify([...told, key].slice(-MAX_NOTIFIED)))
  return true
}

/** @param data what waits and what happened, null until it is read.
 *  @param letBe reads the runs that the owner put aside.
 *  @param onOpen shows what a pressed notice is about. */
export function useNotifications(data: AttentionData | null, letBe: () => ReadonlySet<string>, onOpen: (ref: NotifyRef) => void): void {
  const held = useRef<NotifyState | null>(null)
  // read just before they are used, and used once: the owner may have changed them on another page or in another window
  const prefs = useRef<Awaited<ReturnType<typeof fetchNotifyPrefs>> | null>(null)
  const open = useRef(onOpen)
  open.current = onOpen
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!data) return
    const fire = (item: NotifyItem): boolean => {
      if (!claim(item.key)) return false
      try {
        const n = new Notification(item.title, { body: item.body, tag: `sutra-${item.key}` })
        n.onclick = () => {
          window.focus()
          open.current(item.ref)
          n.close()
        }
        return true
      } catch {
        return false
      }
    }
    const now = Date.now()
    const focused = document.hasFocus()
    const known = prefs.current
    prefs.current = null
    const before = held.current?.settled ?? {}
    const out = plan(held.current, itemsOf(data.needs, data.heads, letBe(), { finished: true }), {
      now,
      focused,
      permission: permission(),
      minMs: focused ? MIN_MS : MIN_MS + BEHIND_MS,
      holdMs: known ? quietLeft(known.quiet, new Date(now)) : 1,
      nudgesPerHour: known?.nudges ?? null,
      history: readList(NUDGES_KEY, isNumber),
    })
    // what the owner had in front of them is told, for the other windows too
    if (focused && held.current) Object.keys(out.state.settled).forEach((key) => before[key] || claim(key))
    held.current = out.state
    const told = out.notify.filter(fire)
    // a finished run that another window has told does not use up this hour
    const unspent = out.notify.filter(isFinished).length - told.filter(isFinished).length
    if (told.some(isFinished)) keep(NUDGES_KEY, JSON.stringify(out.history.slice(0, out.history.length - unspent).slice(-MAX_NUDGES)))

    if (out.wakeIn === null) return
    let alive = true
    const timer = setTimeout(() => {
      fetchNotifyPrefs()
        .catch(() => ({ quiet: null, nudges: null })) // unknown: a question is told, finished work is not
        .then((read) => {
          if (!alive) return
          prefs.current = read
          setTick((t) => t + 1)
        })
    }, Math.min(out.wakeIn, LOOK_MS))
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [data, letBe, tick])
}

/** The offer to turn the notices on: null when nothing waits, when the browser was asked already, and after "No thanks". */
export function useNoticeOffer(waits: boolean): { enable: () => void; decline: () => void } | null {
  const [, look] = useState(0)
  const enable = useCallback(() => void Notification.requestPermission().then(() => look((n) => n + 1)), [])
  const decline = useCallback(() => {
    keep(DECLINED_KEY, 'off')
    look((n) => n + 1)
  }, [])
  let declined = false
  try {
    declined = localStorage.getItem(DECLINED_KEY) === 'off'
  } catch {
    /* no store: it was not declined */
  }
  return offerOf(waits, permission(), declined) ? { enable, decline } : null
}
