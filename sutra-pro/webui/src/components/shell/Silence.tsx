import type { ReactElement } from 'react'
import { useSilence } from '../../api/reach'
import { clock } from '../../lib/when'
import { Toast } from '../ui/Toast'

/** One line at the foot of the window while the server of the app gives no answer: a page keeps what it showed, and that is old then. */
export function Silence(): ReactElement | null {
  const since = useSilence()
  return since === 0 ? null : <Toast text={`Sutra Pro has not answered since ${clock(since / 1000)}. What you see is from before that. It goes on trying.`} />
}
