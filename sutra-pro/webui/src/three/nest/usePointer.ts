import { useEffect, useRef } from 'react'
import type { HTMLAttributes, PointerEvent, RefObject } from 'react'
import { clamp } from './camera'
import type { Cam } from './camera'

/** A picture whose camera can be moved by hand (the circles of a run, the notes of the Vault). */
interface Movable {
  camera: () => Cam
  /** Moves the picture under the hand: `from` is the camera at the start of the drag. */
  drag: (from: Cam, dx: number, dy: number) => void
  /** `f` times nearer, with the point under (px, py) where it is. */
  wheel: (f: number, px: number, py: number) => void
  light: (id: string) => void
}
interface Does {
  /** The picture stands as it is: no drag, no fingers, no wheel. */
  fixed: boolean
  press: (x: number, y: number) => void
  /** What is under the pointer; true when a press would open it. */
  over: (x: number, y: number) => boolean
  /** The hand let the picture go after a drag. */
  dropped?: () => void
  /** The wheel over a picture that stands as it is. Without it the page scrolls. */
  onWheel?: (dy: number) => void
}

/** What a hand does on a picture: a press, a drag, the wheel, and two fingers, which make it larger and smaller around the point between them. */
export function usePointer(box: RefObject<HTMLDivElement>, stage: Movable, does: Does): Pick<HTMLAttributes<HTMLDivElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onPointerLeave'> {
  const now = useRef(does)
  now.current = does
  const down = useRef<{ x: number; y: number; cam: Cam; far: boolean } | null>(null)
  const fingers = useRef(new Map<number, [number, number]>())
  const spot = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = (box.current as HTMLElement).getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const cursor = (name: string): void => void (box.current && (box.current.dataset.cursor = name))
  const drop = (): void => {
    const d = down.current
    down.current = null
    cursor('')
    if (d?.far) does.dropped?.()
  }
  const pinch = (id: number, to: [number, number]): void => {
    const [a, b] = [...fingers.current.keys()], was = fingers.current
    if (does.fixed || a === undefined || b === undefined || !was.has(id)) return
    const apart = (): number => { const [m, n] = [was.get(a)!, was.get(b)!]; return Math.hypot(m[0] - n[0], m[1] - n[1]) }
    const before = apart()
    was.set(id, to)
    const [m, n] = [was.get(a)!, was.get(b)!]
    if (before > 0 && apart() > 0) stage.wheel(apart() / before, (m[0] + n[0]) / 2, (m[1] + n[1]) / 2)
  }
  useEffect(() => {
    const el = box.current
    if (!el) return // the list stands here
    const wheel = (e: WheelEvent): void => {
      const { fixed, onWheel } = now.current
      if (fixed && !onWheel) return
      e.preventDefault()
      if (fixed) return onWheel!(e.deltaY)
      const [x, y] = spot(e), turn = clamp(e.deltaY * (e.deltaMode ? 30 : 1), -160, 160)
      stage.wheel(Math.exp(-turn * (e.ctrlKey ? 0.008 : 0.0022)), x, y)
    }
    el.addEventListener('wheel', wheel, { passive: false }) // React's own listener cannot stop the page from scrolling
    return () => el.removeEventListener('wheel', wheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `spot` only reads the box
  }, [box, stage])

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      const [x, y] = spot(e)
      if (e.pointerType === 'touch') {
        fingers.current.set(e.pointerId, [x, y])
        if (fingers.current.size > 1) {
          e.currentTarget.setPointerCapture?.(e.pointerId)
          return drop()
        }
      }
      down.current = { x, y, cam: stage.camera(), far: false }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const [x, y] = spot(e)
      if (fingers.current.size > 1) return pinch(e.pointerId, [x, y])
      if (e.buttons === 0) drop() // the button was let go outside
      const d = down.current
      if (d && !does.fixed && (d.far || Math.hypot(x - d.x, y - d.y) > 4)) {
        if (!d.far) {
          d.far = true
          e.currentTarget.setPointerCapture?.(e.pointerId)
          cursor('hold')
        }
        stage.drag(d.cam, x - d.x, y - d.y)
      } else if (!d) cursor(does.over(x, y) ? 'go' : '')
    },
    onPointerUp: (e: PointerEvent) => {
      fingers.current.delete(e.pointerId)
      const d = down.current
      drop()
      if (d && !d.far) does.press(d.x, d.y)
    },
    onPointerCancel: (e: PointerEvent) => {
      fingers.current.delete(e.pointerId)
      down.current = null
    },
    onPointerLeave: () => stage.light(''),
  }
}
