/** What a dot in the Agent Org means: which messages are news, and how the owner's place in a chat is kept. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { noteOf, rememberSeen, seenOf, unseenOf, SEEN_KEY } from '../hooks/useUnseenMessages'

/* ---------------- what counts as an unseen message ---------------- */

describe('noteOf — the chat.message frames that earn a dot', () => {
  it('takes an agent line in a session', () => {
    expect(noteOf({ session_id: 'cs_0000000000aa', message: { id: 12, who: 'web', ask: '' } })).toEqual({
      sessionId: 'cs_0000000000aa',
      messageId: 12,
    })
  })
  it('skips the owner’s own line, a question put to a function, and anything malformed', () => {
    expect(noteOf({ session_id: 'cs_0000000000aa', message: { id: 12, who: 'user' } })).toBeNull()
    expect(noteOf({ session_id: 'cs_0000000000aa', message: { id: 12, who: 'web', ask: 'identity' } })).toBeNull()
    expect(noteOf({ session_id: '', message: { id: 12, who: 'web' } })).toBeNull()
    expect(noteOf({ session_id: 'cs_0000000000aa', message: { id: 0, who: 'web' } })).toBeNull()
    expect(noteOf({ session_id: 'cs_0000000000aa' })).toBeNull()
    expect(noteOf(null)).toBeNull()
  })
})

describe('unseenOf', () => {
  it('is the sessions whose newest message is above the seen marker', () => {
    const latest = { a: 7, b: 3, c: 1 }
    const seen = (sid: string): number => ({ a: 7, b: 0 } as Record<string, number>)[sid] ?? 0
    expect(Array.from(unseenOf(latest, seen)).sort()).toEqual(['b', 'c'])
  })
})

describe('the seen marker', () => {
  afterEach(() => vi.unstubAllGlobals())
  const fakeStore = (): { store: Record<string, string> } => {
    const store: Record<string, string> = {}
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => void (store[k] = v),
      removeItem: (k: string) => void delete store[k],
      clear: () => void Object.keys(store).forEach((k) => delete store[k]),
      key: () => null,
      length: 0,
    })
    return { store }
  }

  it('writes the old UI’s own key and never goes backwards', () => {
    const { store } = fakeStore()
    rememberSeen('cs_0000000000aa', 3)
    rememberSeen('cs_0000000000aa', 7)
    expect(store[`${SEEN_KEY}cs_0000000000aa`]).toBe('7')
    expect(seenOf('cs_0000000000aa')).toBe(7)
    rememberSeen('cs_0000000000aa', 3)
    expect(seenOf('cs_0000000000aa')).toBe(7)
  })

  it('without a usable store it is kept until the page is closed', () => {
    vi.stubGlobal('localStorage', {})
    expect(seenOf('cs_0000000000bb')).toBe(0)
    rememberSeen('cs_0000000000bb', 4)
    expect(seenOf('cs_0000000000bb')).toBe(4)
  })
})
