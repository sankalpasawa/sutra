import { useRef } from 'react'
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

/** Puts the keyboard on the largest part of the page that scrolls, so that its keys work at once. Only for this press: a page that could always be focused would take
 *  the focus of every click, and the keys that scroll would do nothing. */
function goTo(page: HTMLElement): void {
  const scrolls = (el: HTMLElement): boolean => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)
  const size = (el: HTMLElement): number => el.clientWidth * el.clientHeight
  const to = [...page.querySelectorAll<HTMLElement>('*')].filter(scrolls).sort((a, b) => size(b) - size(a))[0] ?? page
  if (!to.hasAttribute('tabindex')) {
    to.tabIndex = -1
    to.classList.add('gone-to')
    to.addEventListener('blur', () => (to.removeAttribute('tabindex'), to.classList.remove('gone-to')), { once: true })
  }
  to.focus()
}

/** The default app frame: the sidebar + animated main pane (a request asks for what it needs when it is sent, hooks/useGate). A project needs the width,
 *  so there the sidebar starts as a strip of icons (the owner can still open it, and can switch this off in Settings, Look). */
export function StandardLayout(): ReactElement {
  const { pathname } = useLocation()
  const page = useRef<HTMLElement>(null)
  return (
    <div className="app" onKeyDownCapture={whileComposing}>
      <button type="button" className="btn skip" onClick={() => page.current && goTo(page.current)}>
        Go to the page
      </button>
      <Sidebar compact={/^\/(team|project)(\/|$)/.test(pathname)} />
      <main className="main" ref={page}>
        <AnimatedOutlet />
      </main>
      <CliSetupGate />
      <Notices />
      <SendingToast />
      <Silence />
    </div>
  )
}
