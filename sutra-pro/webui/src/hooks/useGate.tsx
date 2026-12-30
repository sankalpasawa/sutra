import { useCallback, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchSetup } from '../api/cliSetup'
import { fetchSandbox, shouldAsk } from '../api/sandbox'
import { GateModel } from '../components/setup/GateModel'
import { GateRoom } from '../components/setup/GateRoom'

/** True when Claude (or another model) can answer. The quick answer is enough when it is yes; else the program itself is asked, so one that was
 *  installed a minute ago counts. A read that fails never holds a request back: the run itself says what is wrong. */
const modelReady = async (): Promise<boolean> => {
  try {
    return (await fetchSetup()).ready || (await fetchSetup(true)).ready
  } catch {
    return true
  }
}
const roomReady = async (): Promise<boolean> => {
  try {
    return !shouldAsk(await fetchSandbox())
  } catch {
    return true
  }
}

/** What must be there before a request can start work. `pass` answers true when it may go: at once, or as soon as the owner has set up what was
 *  missing in the window that `gate` draws. "Not now" answers false, and the request stays where it was written. */
export function useGate(): { pass: () => Promise<boolean>; gate: ReactElement | null } {
  const [open, setOpen] = useState<'model' | 'room' | null>(null)
  const answer = useRef<(go: boolean) => void>(() => undefined)
  const ask = useCallback(
    (which: 'model' | 'room'): Promise<boolean> =>
      new Promise((done) => {
        answer.current = (go) => {
          setOpen(null)
          done(go)
        }
        setOpen(which)
      }),
    [],
  )
  const pass = useCallback(async (): Promise<boolean> => {
    if (!(await modelReady()) && !(await ask('model'))) return false
    if (!(await roomReady()) && !(await ask('room'))) return false
    return true
  }, [ask])
  const props = { onReady: () => answer.current(true), onClose: () => answer.current(false) }
  return { pass, gate: open === 'model' ? <GateModel kept {...props} /> : open === 'room' ? <GateRoom {...props} /> : null }
}
