import type { KeyboardEvent, ReactElement } from 'react'
import { useLocation } from 'react-router-dom'
import { Notices } from './Notices'
import { SendingToast } from './SendingToast'
import { Sidebar } from './Sidebar'
import { Silence } from './Silence'
import { CliSetupGate } from '../setup/CliSetupGate'
import { AnimatedOutlet } from '../../motion/AnimatedOutlet'

/** While a word is put together (Japanese, Chinese, Korean) its keys belong to the input method: the Enter that takes a word sends nothing, in no box of
 *  the app. Safari says so with the key code only. */
const whileComposing = (e: KeyboardEvent): void => {
  if (e.nativeEvent.isComposing || e.keyCode === 229) e.stopPropagation()
}

/** The default app frame: the sidebar + animated main pane (a request asks for what it needs when it is sent, screens/start/useGate). A project needs the width,
 *  so there the sidebar starts as a strip of icons (the owner can still open it, and can switch this off in Settings, Look). */
export function StandardLayout(): ReactElement {
  const { pathname } = useLocation()
  return (
    <div className="app" onKeyDownCapture={whileComposing}>
      <Sidebar compact={/^\/(team|project)(\/|$)/.test(pathname)} />
      <main className="main">
        <AnimatedOutlet />
      </main>
      <CliSetupGate />
      <Notices />
      <SendingToast />
      <Silence />
    </div>
  )
}
