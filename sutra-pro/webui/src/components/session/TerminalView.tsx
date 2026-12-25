import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import type { ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useTheme } from '../../lib/theme'
import { colourResolver } from '../../three/scenePaint'
import { CopyButton } from '../ui/CopyButton'
import { layouter } from './terminalText'

/** Lines kept above the screen: more than the loaded events can make in practice, and still bounded. */
const SCROLLBACK = 20_000
const COLOUR_CODES = /\u001b\[\d+m/g

/** The terminal's colours, from the design tokens as the page's theme has them now. */
function readTheme(): ITheme {
  const c = colourResolver()
  try {
    return {
      background: c.of('var(--bg)'),
      foreground: c.of('var(--ink)'),
      cursor: c.of('var(--bg)'), // nothing is typed here: no cursor to see
      cursorAccent: c.of('var(--bg)'),
      selectionBackground: c.of('var(--blue-bg)'),
      selectionForeground: c.of('var(--ink)'),
      red: c.of('var(--red)'),
      green: c.of('var(--green)'),
      yellow: c.of('var(--amber)'),
      blue: c.of('var(--blue)'),
      magenta: c.of('var(--accent)'), // the line above a call
      white: c.of('var(--muted)'), // a command's output
      brightBlack: c.of('var(--muted)'),
    }
  } finally {
    c.dispose()
  }
}

const monoFont = (): string => getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() || 'monospace'

/** A terminal to read, never to type in (D874): it writes `text` and, while that only grows, just its new end. xterm.js draws inside the one
 *  box this component gives it, as Three.js draws in its canvas; the text comes from `terminalText`, with every control code of an agent's own taken out. */
export default function TerminalView({ text, label }: { text: string; label: string }): ReactElement {
  const box = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const written = useRef('')
  const latest = useRef(text)
  const lay = useRef(layouter())
  const { effective } = useTheme()

  /** Writes what is new of the text; all of it again when something above changed (earlier events, a call's row in place of its live text) or the
   *  width did, and then leaves a reader who scrolled up where they were. */
  const draw = (t: Terminal): void => {
    const now = lay.current(latest.current, t.cols)
    if (now === written.current) return
    if (written.current !== '' && now.startsWith(written.current)) t.write(now.slice(written.current.length))
    else {
      const { viewportY, baseY } = t.buffer.active
      t.reset()
      t.write(now, () => {
        if (viewportY < baseY) t.scrollToLine(viewportY)
      })
    }
    written.current = now
  }

  useEffect(() => {
    const el = box.current
    if (!el) return
    const t = new Terminal({
      disableStdin: true,
      convertEol: true,
      screenReaderMode: true,
      cursorBlink: false,
      cursorInactiveStyle: 'none',
      fontSize: 12,
      lineHeight: 1.35,
      fontFamily: monoFont(),
      scrollback: SCROLLBACK,
      minimumContrastRatio: 4.5,
      theme: readTheme(),
    })
    const fit = new FitAddon()
    t.loadAddon(fit)
    // the keys belong to the page (Tab leaves, Esc closes, Ctrl+C copies); only the ones that scroll are used here
    t.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || e.ctrlKey || e.metaKey || e.altKey) return false
      if (e.key === 'PageUp') t.scrollPages(-1)
      else if (e.key === 'PageDown') t.scrollPages(1)
      else if (e.key === 'ArrowUp') t.scrollLines(-1)
      else if (e.key === 'ArrowDown') t.scrollLines(1)
      else if (e.key === 'Home') t.scrollToTop()
      else if (e.key === 'End') t.scrollToBottom()
      else return false
      e.preventDefault()
      return false
    })
    t.open(el)
    fit.fit()
    term.current = t
    written.current = ''
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      const was = t.cols
      fit.fit()
      if (t.cols !== was) draw(t)
    })
    watch?.observe(el)
    return () => {
      watch?.disconnect()
      term.current = null
      t.dispose()
    }
  }, [])

  useEffect(() => {
    if (term.current) term.current.options.theme = readTheme()
  }, [effective])

  useEffect(() => {
    latest.current = text
    if (term.current) draw(term.current)
  }, [text])

  return (
    <div className="as-term">
      <div className="as-term-tools" role="toolbar" aria-label="Terminal">
        <button type="button" className="as-btn" onClick={() => term.current?.scrollToBottom()}>
          Jump to latest
        </button>
        <CopyButton label="terminal text" value={text.replace(COLOUR_CODES, '')} text="Copy all" className="as-btn" ariaLabel="Copy all the terminal shows" />
      </div>
      <div className="as-term-frame">
        <div className="as-term-box" ref={box} role="group" aria-label={label} />
      </div>
    </div>
  )
}
