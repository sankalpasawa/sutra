import type { ReactElement } from 'react'
import { isNewToday } from '../../api/libraryItems'
import type { MadeBy } from '../../api/libraryItems'

interface Used {
  reused: number
  madeBy: MadeBy | null
  mtime: number | null
}

/** The words of a card's footer about use and age (deck 10: "reused 6×", "new today"). The count is the server's (runs that used the item, the run that
 *  made it never counted); an item no run used says so instead of showing a zero, and one an agent wrote in the last day is "new today". Pure. */
export function reuseWords(item: Used, now: number): string {
  const fresh = isNewToday(item, now)
  const parts: string[] = []
  if (item.reused > 0) parts.push(`reused ${item.reused.toLocaleString()}×`)
  else if (!fresh) parts.push('not reused yet')
  if (fresh) parts.push('new today')
  return parts.join(' · ')
}

/** One quiet line in a card's footer: how often the item was reused and how new it is. */
export function ReuseNote({ item }: { item: Used }): ReactElement {
  const title = item.reused > 0 ? `${item.reused.toLocaleString()} ${item.reused === 1 ? 'run' : 'runs'} used this; the run that made it is not counted` : undefined
  return (
    <span className="reuse" title={title}>
      {reuseWords(item, Date.now())}
    </span>
  )
}
