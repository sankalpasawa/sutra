import { useEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode, RefObject } from 'react'
import '../../styles/page-frame.css'

export type Device = 'laptop' | 'phone'

/** The widths a page is drawn at, in CSS px: a laptop screen and a phone. The frame is scaled to fit the room; its content is never reflowed to it. */
export const DEVICE_WIDTH: Record<Device, number> = { laptop: 1280, phone: 390 }
/** The height of the stage before it is measured (and where nothing can be measured): a page needs some room to be seen at all. */
const FALLBACK_HEIGHT = 560

const DEVICES: ReadonlyArray<{ key: Device; label: string }> = [
  { key: 'laptop', label: 'Laptop' },
  { key: 'phone', label: 'Phone' },
]

/** How much of `device` fits a stage of `room` px wide: never enlarged, never zero. Pure. */
export function deviceScale(device: Device, room: number): number {
  const w = DEVICE_WIDTH[device]
  return room > 0 ? Math.min(1, room / w) : 1
}

/** The size of the stage (the box the page is drawn in), kept up to date; { 0, 0 } where nothing can be measured (jsdom has no ResizeObserver). */
function useStageSize(): [RefObject<HTMLDivElement>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const read = (): void => setSize({ w: el.clientWidth, h: el.clientHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

/** A built page in the one sandboxed frame, with the Laptop / Phone switch. The frame is `sandbox=""` EXACTLY (an opaque origin: no script, no
 *  form, no access to the app), loaded by `src` only (never `srcDoc`), and only ever moved and scaled with a CSS transform. `reload` remounts it
 *  when the page changed while it was open. `bar` is shown at the left of the switch (a caption, a count). */
export function PageFrame({ src, title, reload = 0, bar }: { src: string; title: string; reload?: number; bar?: ReactNode }): ReactElement {
  const [device, setDevice] = useState<Device>('laptop')
  const [stage, size] = useStageSize()
  const w = DEVICE_WIDTH[device]
  const scale = deviceScale(device, size.w)
  const height = size.h > 0 ? Math.round(size.h / scale) : FALLBACK_HEIGHT
  return (
    <div className="pf">
      <div className="pf-bar">
        <span className="pf-caption trunc">{bar}</span>
        <div className="pf-switch" role="group" aria-label="Page width">
          {DEVICES.map((d) => (
            <button key={d.key} type="button" className={`pf-seg${d.key === device ? ' on' : ''}`} aria-pressed={d.key === device} onClick={() => setDevice(d.key)}>
              {d.label}
            </button>
          ))}
        </div>
      </div>
      <div className="pf-stage" ref={stage} data-device={device}>
        <div className="pf-device" style={{ width: w, height, transform: `translateX(-50%) scale(${scale})` }} data-scale={scale.toFixed(3)}>
          <iframe key={reload} className="pf-frame" sandbox="" title={title} src={src} />
        </div>
      </div>
    </div>
  )
}
