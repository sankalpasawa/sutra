import type { ReactElement } from 'react'
import { isNewToday } from '../../api/libraryItems'
import type { MadeBy } from '../../api/libraryItems'

interface Used {
  reused: number
  madeBy: MadeBy | null
  mtime: number | null
}

/** The words of a card's footer about use and age (deck 10: "reused 6×", "new today"). The count is the server's (runs that used the item, the run that
 *  made it never counted). A template no run used says "not reused yet" instead of a zero; a skill never says it, because no run records which skill it
 *  used (`counted: false`), so its footer shows a count only when the server sends one. One an agent wrote in the last day is "new today". Pure. */
export function reuseWords(item: Used, now: number, counted: boolean): string {
  const fresh = isNewToday(item, now)
  const parts: string[] = []
  if (item.reused > 0) parts.push(`reused ${item.reused.toLocaleString()}×`)
  else if (counted && !fresh) parts.push('not reused yet')
  if (fresh) parts.push('new today')
  return parts.join(' · ')
}

/** One quiet line in a card's footer: how often the item was reused and how new it is; nothing when there is nothing true to say. */
export function ReuseNote({ item, counted = true }: { item: Used; counted?: boolean }): ReactElement | null {
  const words = reuseWords(item, Date.now(), counted)
  if (words === '') return null
  const title = item.reused > 0 ? `${item.reused.toLocaleString()} ${item.reused === 1 ? 'run' : 'runs'} used this; the run that made it is not counted` : undefined
  return (
    <span className="reuse" title={title}>
      {words}
    </span>
  )
}
