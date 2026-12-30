import { useCallback, useEffect, useState } from 'react'
import type { RefObject } from 'react'

export interface Heads {
  list: Array<{ level: number; text: string }>
  /** Goes to a heading, and puts the keyboard on it. */
  go: (i: number) => void
}

/** The headings of a text as it stands on the page, so none is named that is not there. `body` is the text: another one has other headings. */
export function useHeads(page: RefObject<HTMLElement>, body: string | undefined): Heads {
  const [list, setList] = useState<Heads['list']>([])
  const find = useCallback(() => [...(page.current?.querySelectorAll<HTMLElement>('.md-h') ?? [])].filter((h) => h.textContent?.trim()), [page])
  useEffect(() => setList(find().map((h) => ({ level: Number(h.tagName.slice(1)), text: h.textContent!.trim() }))), [find, body])
  const go = useCallback(
    (i: number): void => {
      const h = find()[i]
      if (!h) return
      h.tabIndex = -1
      h.scrollIntoView?.({ block: 'start' })
      h.focus({ preventScroll: true })
    },
    [find],
  )
  return { list, go }
}
