/** scroll.ts — reading older messages is never interrupted. Migration of the pure parts of
 *  sutra_app/ui/static/js/chat_scroll.js (GAP-chat-comfort): a transcript follows its newest line
 *  until the reader moves up; then it stays put and a pill says how many messages arrived below.
 */
export const SLOP = 24

export interface ScrollState {
  parked: boolean
  seenId: number
  pill: number
}
export const idleScroll = (): ScrollState => ({ parked: false, seenId: 0, pill: 0 })

/** The highest numeric id among messages (`m-<n>`); a pending `p-<n>` line has no server id. */
export function lastId(messages: Array<{ id: string }>): number {
  let max = 0
  for (const m of messages) {
    const n = m.id.startsWith('m-') ? Number(m.id.slice(2)) : NaN
    if (Number.isFinite(n) && n > max) max = n
  }
  return max
}

/** How many messages have a server id above the last the reader saw. */
export function newCount(messages: Array<{ id: string }>, seenId: number): number {
  let n = 0
  for (const m of messages) {
    const id = m.id.startsWith('m-') ? Number(m.id.slice(2)) : NaN
    if (Number.isFinite(id) && id > seenId) n += 1
  }
  return n
}

/** px between the bottom of the view and the bottom of the content. */
export function distance(el: HTMLElement | null): number {
  if (!el) return 0
  return Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop)
}

/** The pill label: "" for 0, "N new messages below", or "Reply in progress" while one streams. */
export function pillLabel(n: number, opts: { live?: boolean } = {}): string {
  if (opts.live) return 'Reply in progress'
  const count = Math.max(0, Math.floor(n))
  if (count === 0) return ''
  return count === 1 ? '1 new message below' : `${count} new messages below`
}
