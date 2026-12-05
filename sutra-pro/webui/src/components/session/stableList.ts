import { useRef } from 'react'

/** The list as it was last time while it still holds the same items in the same order, else the new list. A feed that builds a new
 *  array on every poll, even when the page was empty, would otherwise make everything keyed on the list (the conversation, the raw
 *  rows, "Copy all") start over once a second. Comparing the items is one pass over references, never over their content. */
export function useStableList<T>(list: T[]): T[] {
  const last = useRef(list)
  const kept = last.current
  if (kept !== list && !(kept.length === list.length && kept.every((item, i) => item === list[i]))) last.current = list
  return last.current
}
