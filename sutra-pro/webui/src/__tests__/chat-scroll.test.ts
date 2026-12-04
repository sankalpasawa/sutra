/** Scroll pinning (components/chat/scroll.ts) — reading older messages is never interrupted.
 *  Migration of the pure parts of sutra_app/ui/static/js/chat_scroll.js: the transcript follows its
 *  newest line until the reader moves up, then stays put and says how many messages arrived below.
 *  These are the four pieces <LiveChat> pins the transcript with (LiveChat.tsx:23).
 */
import { distance, idleScroll, lastId, newCount, pillLabel, SLOP } from '../components/chat/scroll'

const ids = (...list: string[]): Array<{ id: string }> => list.map((id) => ({ id }))

/** A scroll box with the geometry a browser would report. */
function box(scrollHeight: number, clientHeight: number, scrollTop: number): HTMLElement {
  const el = document.createElement('div')
  Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true })
  Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true })
  el.scrollTop = scrollTop
  return el
}

describe('lastId', () => {
  it('is the highest stored id, ignoring the owner’s not-yet-stored lines', () => {
    expect(lastId(ids('m-1', 'm-9', 'm-4'))).toBe(9)
    expect(lastId(ids('m-3', 'p-0', 'p-1'))).toBe(3)
  })

  it('is 0 when nothing is stored yet', () => {
    expect(lastId([])).toBe(0)
    expect(lastId(ids('p-0'))).toBe(0)
    expect(lastId(ids('m-oops'))).toBe(0)
  })
})

describe('newCount', () => {
  it('counts only the stored messages above the last one the reader saw', () => {
    const thread = ids('m-1', 'm-2', 'm-3', 'm-4')
    expect(newCount(thread, 2)).toBe(2)
    expect(newCount(thread, 4)).toBe(0)
    expect(newCount(thread, 0)).toBe(4)
  })

  it('never counts the owner’s own pending line as something new below', () => {
    expect(newCount(ids('m-5', 'p-0'), 5)).toBe(0)
  })
})

describe('distance', () => {
  it('is the px between the bottom of the view and the bottom of the content', () => {
    expect(distance(box(1000, 400, 0))).toBe(600)
    expect(distance(box(1000, 400, 600))).toBe(0)
    // already past the end (elastic scroll): never negative
    expect(distance(box(1000, 400, 900))).toBe(0)
    expect(distance(null)).toBe(0)
  })

  it('reads "at the bottom" within the slop <LiveChat> pins with', () => {
    expect(distance(box(1000, 400, 590)) <= SLOP).toBe(true)
    expect(distance(box(1000, 400, 500)) <= SLOP).toBe(false)
  })
})

describe('pillLabel', () => {
  it('says nothing when nothing arrived below', () => {
    expect(pillLabel(0)).toBe('')
    expect(pillLabel(-3)).toBe('')
  })

  it('counts the messages below, in the owner’s words', () => {
    expect(pillLabel(1)).toBe('1 new message below')
    expect(pillLabel(4)).toBe('4 new messages below')
  })

  it('a streaming reply wins over the count', () => {
    expect(pillLabel(0, { live: true })).toBe('Reply in progress')
    expect(pillLabel(7, { live: true })).toBe('Reply in progress')
  })
})

describe('idleScroll', () => {
  it('starts following the newest line, with nothing seen and no pill', () => {
    expect(idleScroll()).toEqual({ parked: false, seenId: 0, pill: 0 })
  })
})
