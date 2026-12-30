import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactElement, ReactNode, RefObject } from 'react'
import { Icon } from './Icon'
import { Seg } from './controls'
import '../../styles/page-frame.css'

export type Device = 'laptop' | 'phone'

/** The widths a page is drawn at. A wider frame gives a laptop its own width; a narrower one shows the whole page smaller, never a narrow layout of it. */
export const DEVICE_WIDTH: Record<Device, number> = { laptop: 1024, phone: 344 }
/** The height where nothing can be measured. */
const FALLBACK_HEIGHT = 560

/** How wide the page is drawn in `room`, and how much of its size that leaves. */
export function deviceFit(device: Device, room: number): { width: number; scale: number } {
  const own = DEVICE_WIDTH[device]
  if (room <= 0) return { width: own, scale: 1 }
  return device === 'laptop' ? { width: Math.max(own, room), scale: Math.min(1, room / own) } : { width: own, scale: Math.min(1, room / own) }
}

/** The size of the box the page is drawn in, kept up to date; zero where nothing can be measured. */
function useSize(): [RefObject<HTMLDivElement>, { w: number; h: number }] {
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

const words = (icon: 'laptop' | 'phone', text: string): ReactNode => (
  <>
    <Icon name={icon} size={14} />
    {text}
  </>
)

/** A built page in the one sandboxed frame, as a laptop or a phone shows it. The frame is `sandbox=""` exactly: no script, no form, no access to the app. It is
 *  loaded by its address only. `reload` draws it again when the page changed while it was open; `bar` says something about it; `tools` stand at the right; `scripted`: the page
 *  has scripts, so what it draws with them is missing here. */
export function PageFrame({ src, title, reload = 0, bar, tools, scripted }: { src: string; title: string; reload?: number | string; bar?: ReactNode; tools?: ReactNode; scripted?: boolean }): ReactElement {
  const [device, setDevice] = useState<Device>('laptop')
  const [stage, size] = useSize()
  const { width, scale } = deviceFit(device, size.w)
  const height = size.h > 0 ? Math.round(size.h / scale) : FALLBACK_HEIGHT
  return (
    <div className="pf">
      <div className="pf-bar">
        <Icon name="globe" size={14} />
        <span className="k-gr k-ell">{bar ?? title}</span>
        <Seg small label="Page width" value={device} onChange={setDevice} options={[{ value: 'laptop', label: words('laptop', 'Laptop') }, { value: 'phone', label: words('phone', 'Phone') }]} />
        {tools}
      </div>
      {scripted && <p className="pf-note">Shown without its scripts. Open it to see it work.</p>}
      <div className="pf-stage" ref={stage} data-device={device}>
        <div className="pf-device" style={{ '--w': `${width}px`, '--h': `${height}px`, '--s': scale } as CSSProperties} data-scale={scale.toFixed(3)}>
          <iframe key={reload} sandbox="" title={title} src={src} />
        </div>
      </div>
    </div>
  )
}
