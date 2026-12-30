import { useSyncExternalStore } from 'react'
import { ApiError } from '../api/client'
import { sendShare } from '../api/sharedLibrary'
import type { ShareRef, ShareResult, ShareSeen } from '../api/sharedLibrary'

/** How a send ended. `lost`: no answer came, so it may have gone out; `unsent`: the server took nothing. */
export type SendEnd = { kind: 'sent'; result: ShareResult } | { kind: 'refused'; seen: ShareSeen } | { kind: 'lost' } | { kind: 'unsent' }
/** One thing on its way to the library that everyone who uses Sutra shares. It goes on when its window is closed, so it is kept here and not in the window. */
export interface Sending {
  key: string
  name: string
  seen: ShareSeen
  end: SendEnd | null
  /** Its window is closed: the shell says how it goes (components/shell/SendingToast). */
  away: boolean
}

const NONE: readonly Sending[] = []
let all: readonly Sending[] = NONE
const told = new Set<() => void>()
const watch = (f: () => void): (() => void) => {
  told.add(f)
  return () => void told.delete(f)
}
const set = (next: readonly Sending[]): void => {
  all = next
  told.forEach((f) => f())
}
const change = (key: string, part: Partial<Sending>): void => set(all.map((s) => (s.key === key ? { ...s, ...part } : s)))

export const sendingKey = (item: ShareRef): string => JSON.stringify(item)
export const useSending = (key: string): Sending | undefined => useSyncExternalStore(watch, () => all).find((s) => s.key === key)
/** The first one whose window is closed. */
export const useAway = (): Sending | undefined => useSyncExternalStore(watch, () => all).find((s) => s.away)

/** Sends exactly what `seen` showed. The same thing is never sent again while it is on its way. */
export async function passOn(dept: string, item: ShareRef, name: string, seen: ShareSeen): Promise<void> {
  const key = sendingKey(item)
  if (all.some((s) => s.key === key && !s.end)) return
  set([...all.filter((s) => s.key !== key), { key, name, seen, end: null, away: false }])
  try {
    const got = await sendShare(dept, item, seen.digest)
    change(key, { end: got.ok ? { kind: 'sent', result: got } : { kind: 'refused', seen: { ...(got.seen.name ? got.seen : seen), ok: false, refusal: got.refusal } } })
  } catch (err) {
    change(key, { end: err instanceof ApiError && err.status >= 400 && err.status < 500 ? { kind: 'unsent' } : { kind: 'lost' } })
  }
}
/** Its window is open again. */
export const comeBack = (key: string): void => change(key, { away: false })
/** Its window is closed: one that is over has been read there, one on its way goes on. */
export const leave = (key: string): void => (all.find((s) => s.key === key)?.end ? forget(key) : change(key, { away: true }))
export const forget = (key: string): void => set(all.filter((s) => s.key !== key))
