import { useRef, useState } from 'react'
import type { ClipboardEvent, KeyboardEvent, ReactElement } from 'react'
import { LIMITS } from '../../api/recipes'
import { Button, IconButton } from '../../components/ui/Button'

/** The steps of a recipe, one box each. The handle moves a step: drag it, or press the arrow keys on it. A list that is pasted becomes a step for each line. */
export function StepRows({ steps, onChange }: { steps: readonly string[]; onChange: (steps: string[]) => void }): ReactElement {
  const list = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const focus = (i: number, what: 'input' | '.rc-grip'): void => {
    requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>(what)[i]?.focus())
  }
  const put = (i: number, text: string): void => onChange(steps.map((s, k) => (k === i ? text : s)))
  const move = (from: number, to: number): void => {
    if (to < 0 || to >= steps.length || from === to) return
    const next = [...steps]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
  }
  const add = (at: number): void => {
    if (steps.length >= LIMITS.procedure) return
    onChange([...steps.slice(0, at), '', ...steps.slice(at)])
    focus(at, 'input')
  }
  const paste = (e: ClipboardEvent<HTMLInputElement>, i: number): void => {
    const lines = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.trim().replace(/^(?:\d+[.)]|[-*•])\s+/, '')).filter(Boolean)
    if (lines.length < 2) return
    e.preventDefault()
    onChange([...steps.slice(0, i), ...(steps[i].trim() ? [steps[i]] : []), ...lines, ...steps.slice(i + 1)])
  }
  const key = (e: KeyboardEvent, i: number): void => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!step) return
    e.preventDefault()
    move(i, i + step)
    focus(Math.min(steps.length - 1, Math.max(0, i + step)), '.rc-grip')
  }
  return (
    <div className="k-col rc-rows" ref={list}>
      {steps.map((text, i) => (
        <div
          key={i}
          className="k-row"
          data-drag={drag === i || undefined}
          onDragOver={(e) => {
            if (drag === null) return
            e.preventDefault()
            if (drag !== i) {
              move(drag, i)
              setDrag(i)
            }
          }}
        >
          <span className="k-num k-t13 k-m rc-no">{i + 1}</span>
          <IconButton className="rc-grip" icon="dots" small size={15} label={`Move step ${i + 1}`} title="Drag to move" draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onKeyDown={(e) => key(e, i)} />
          <input
            className="k-in"
            aria-label={`Step ${i + 1}`}
            maxLength={LIMITS.line}
            value={text}
            onChange={(e) => put(i, e.target.value)}
            onPaste={(e) => paste(e, i)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              add(i + 1)
            }}
          />
          <IconButton small icon="x" size={13} label={`Take step ${i + 1} out`} disabled={steps.length === 1} onClick={() => onChange(steps.filter((_, k) => k !== i))} />
        </div>
      ))}
      <div>
        <Button look="ghost" icon="plus" disabled={steps.length >= LIMITS.procedure} onClick={() => add(steps.length)}>
          Add a step
        </Button>
      </div>
    </div>
  )
}
