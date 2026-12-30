import { useEffect, useMemo, useRef } from 'react'
import type { ReactElement } from 'react'
import { motion } from 'framer-motion'
import { markParts } from '../../api/rawchat'
import { useEnter } from '../../motion/transitions'

const Words = ({ text, needle }: { text: string; needle: string }): ReactElement => (
  <>{markParts(text, needle).map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : p.text))}</>
)

/** A text as it was sent, line by line. The numbers are drawn beside the lines, so a copy takes the words only. With `needle` its first place comes into view;
 *  with `follow` the end stays in view while the text grows, until the reader moves up. */
export function Lines({ label, text, needle = '', follow }: { label: string; text: string; needle?: string; follow?: boolean }): ReactElement {
  const lines = useMemo(() => text.replace(/\n$/, '').split('\n'), [text])
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  useEffect(() => {
    if (needle) box.current?.querySelector('mark')?.scrollIntoView?.({ block: 'center' })
  }, [needle, label])
  useEffect(() => {
    if (follow && atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [follow, text])
  return (
    <motion.div
      {...useEnter()}
      ref={box}
      className="k-cb rc-lines"
      role="region"
      aria-label={label}
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      {lines.map((l, i) => (
        <div key={i} data-n={i + 1}>
          {needle ? <Words text={l} needle={needle} /> : l}
        </div>
      ))}
    </motion.div>
  )
}
