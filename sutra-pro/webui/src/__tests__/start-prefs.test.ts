/** What Start keeps in this browser (lib/startPrefs.ts): the recent projects, and the lists of ids (hidden questions, kept decisions). Storage can be
 *  empty, hold rubbish or throw (a private window); the page must work in every case. */
import { RECENT_MAX, pushRecent, readIds, writeIds } from '../lib/startPrefs'
import { installMemoryStorage } from '../test/memoryStorage'

let storage: ReturnType<typeof installMemoryStorage>
beforeEach(() => {
  storage = installMemoryStorage()
})
afterEach(() => storage.restore())

describe('pushRecent', () => {
  // mutation: drop the `.slice(0, RECENT_MAX)` -> a sixth pick stays and this goes red
  it('puts the newest first and keeps five', () => {
    let ids: string[] = []
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) ids = pushRecent(ids, id)
    expect(ids).toEqual(['f', 'e', 'd', 'c', 'b'])
    expect(ids).toHaveLength(RECENT_MAX)
    expect(RECENT_MAX).toBe(5)
  })

  // mutation: drop the `filter` -> a project picked twice is listed twice and this goes red
  it('moves a project picked again to the front instead of listing it twice', () => {
    expect(pushRecent(['c', 'b', 'a'], 'a')).toEqual(['a', 'c', 'b'])
  })

  // mutation: drop the empty check -> the org chat (no project) is remembered as "" and this goes red
  it('never keeps the org chat, an empty pick', () => {
    expect(pushRecent(['a'], '')).toEqual(['a'])
    expect(pushRecent(['a'], '  ')).toEqual(['a'])
  })

  it('does not change the list it was given', () => {
    const before = ['a', 'b']
    pushRecent(before, 'c')
    expect(before).toEqual(['a', 'b'])
  })
})

describe('readIds and writeIds', () => {
  it('round-trips a list, and removes the key for an empty one', () => {
    writeIds('k', ['1', '2'])
    expect(storage.store.getItem('k')).toBe('["1","2"]')
    expect(readIds('k')).toEqual(['1', '2'])
    writeIds('k', [])
    expect(storage.store.getItem('k')).toBeNull()
    expect(readIds('k')).toEqual([])
  })

  // mutation: return the parsed value unfiltered -> a number in the list comes back and this goes red
  it('reads nothing from rubbish: bad JSON, a non-list, and anything in a list that is not a string', () => {
    storage.store.setItem('k', '{not json')
    expect(readIds('k')).toEqual([])
    storage.store.setItem('k', '{"a":1}')
    expect(readIds('k')).toEqual([])
    storage.store.setItem('k', '["a",3,null,"b"]')
    expect(readIds('k')).toEqual(['a', 'b'])
  })

  it('does not throw when storage does', () => {
    const real = window.localStorage
    const blocked = () => {
      throw new Error('blocked')
    }
    Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: blocked, setItem: blocked, removeItem: blocked } })
    try {
      expect(readIds('k')).toEqual([])
      expect(() => writeIds('k', ['1'])).not.toThrow()
      expect(() => writeIds('k', [])).not.toThrow()
    } finally {
      Object.defineProperty(window, 'localStorage', { configurable: true, value: real })
    }
  })
})
