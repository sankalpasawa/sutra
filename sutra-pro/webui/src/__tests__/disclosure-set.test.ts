import { act, renderHook } from '@testing-library/react'
import { ancestorsOf, useDisclosureSet } from '../hooks/useDisclosure'

describe('useDisclosureSet', () => {
  it('starts with every key closed', () => {
    const { result } = renderHook(() => useDisclosureSet())
    expect(result.current.isOpen('a')).toBe(false)
    expect(result.current.isOpen('a/b')).toBe(false)
  })

  it('toggle opens and closes one key and leaves the rest alone', () => {
    const { result } = renderHook(() => useDisclosureSet())
    act(() => result.current.toggle('a'))
    expect(result.current.isOpen('a')).toBe(true)
    expect(result.current.isOpen('b')).toBe(false)
    act(() => result.current.toggle('a'))
    expect(result.current.isOpen('a')).toBe(false)
  })

  it('reveal(["a","a/b"]) opens exactly those, never closes, and is a no-op when they are already open', () => {
    const { result } = renderHook(() => useDisclosureSet())
    act(() => result.current.toggle('z'))
    act(() => result.current.reveal(['a', 'a/b']))
    expect(['a', 'a/b', 'z', 'a/b/c', 'q'].map((k) => result.current.isOpen(k))).toEqual([true, true, true, false, false])

    // the person closes "a"; revealing something else does not reopen it
    act(() => result.current.toggle('a'))
    act(() => result.current.reveal(['a/b']))
    expect(result.current.isOpen('a')).toBe(false)

    // a key that is already open stays open when a reveal names it beside a closed one
    act(() => result.current.reveal(['a/b', 'a/c']))
    expect(['a/b', 'a/c'].map((k) => result.current.isOpen(k))).toEqual([true, true])

    const before = result.current.isOpen
    act(() => result.current.reveal(['a/b', 'z']))
    expect(result.current.isOpen).toBe(before) // nothing changed, so no new state
    expect(result.current.isOpen('a/b')).toBe(true)
  })

  it('collapseAll closes everything; with nothing open it changes nothing', () => {
    const { result } = renderHook(() => useDisclosureSet())
    const first = result.current.isOpen
    act(() => result.current.collapseAll())
    expect(result.current.isOpen).toBe(first)

    act(() => result.current.reveal(['a', 'a/b', 'c']))
    act(() => result.current.collapseAll())
    expect(['a', 'a/b', 'c'].map((k) => result.current.isOpen(k))).toEqual([false, false, false])
  })

  it('its actions keep one identity across renders, so an effect can depend on them', () => {
    const { result } = renderHook(() => useDisclosureSet())
    const { toggle, reveal, collapseAll } = result.current
    act(() => result.current.toggle('a'))
    expect(result.current.toggle).toBe(toggle)
    expect(result.current.reveal).toBe(reveal)
    expect(result.current.collapseAll).toBe(collapseAll)
  })
})

describe('ancestorsOf', () => {
  const parentOf = new Map<string, string | null>([
    ['dept', null],
    ['dept/runs', 'dept'],
    ['dept/runs/j2', 'dept/runs'],
    ['dept/runs/j2/report.md', 'dept/runs/j2'],
    ['top.md', null],
  ])

  it('is root first and excludes the key itself', () => {
    expect(ancestorsOf(parentOf, 'dept/runs/j2/report.md')).toEqual(['dept', 'dept/runs', 'dept/runs/j2'])
    expect(ancestorsOf(parentOf, 'dept/runs')).toEqual(['dept'])
  })

  it('a root has no ancestors; a key the tree does not hold reveals nothing', () => {
    expect(ancestorsOf(parentOf, 'top.md')).toEqual([])
    expect(ancestorsOf(parentOf, 'dept')).toEqual([])
    expect(ancestorsOf(parentOf, 'not/in/tree.md')).toEqual([])
  })

  it('a cycle in the map ends the walk instead of looping', () => {
    const loop = new Map<string, string | null>([
      ['a', 'b'],
      ['b', 'a'],
    ])
    expect(ancestorsOf(loop, 'a')).toEqual(['b'])
  })
})
