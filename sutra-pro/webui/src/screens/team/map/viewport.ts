/* Where the Map looks (D713): a pan (x, y: where the drawing's origin is on screen, in CSS pixels) and a zoom (k). The tab's buttons, the
 * wheel, drag and pinch change it; the Three.js scene follows it. Kept outside React state so a drag does not re-render the tab. */
export interface View {
  x: number
  y: number
  k: number
}

export const ZOOM_MIN = 0.2
export const ZOOM_MAX = 3

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

export class Viewport {
  v: View = { x: 0, y: 0, k: 1 }
  w = 0
  h = 0
  private fs = new Set<() => void>()
  private tw = 0

  listen(f: () => void): () => void {
    this.fs.add(f)
    return () => void this.fs.delete(f)
  }
  private emit(): void {
    for (const f of this.fs) f()
  }
  set(v: View): void {
    this.tw++
    this.v = { ...v }
    this.emit()
  }
  resize(w: number, h: number): void {
    this.w = w
    this.h = h
    this.emit()
  }
  /** Zoom by `f` about a point of the view (px, py). */
  /** The owner's zoom: it stops a fit that is still gliding, so the glide does not take the view back. */
  zoomAt(f: number, px: number, py: number): void {
    this.tw++
    const { x, y, k } = this.v
    const nk = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, k * f))
    this.set({
      x: px - (px - x) * (nk / k),
      y: py - (py - y) * (nk / k),
      k: nk,
    })
  }
  /** The owner's drag: like zoom, it stops a gliding fit. */
  pan(dx: number, dy: number): void {
    this.tw++
    this.set({ ...this.v, x: this.v.x + dx, y: this.v.y + dy })
  }
  /** Glide to `to` in 300 ms (eased), or jump there when the viewer prefers reduced motion. */
  tween(to: View, reduce: boolean): void {
    if (reduce || typeof requestAnimationFrame !== 'function') return this.set(to)
    const a = { ...this.v }
    const id = ++this.tw
    const t0 = performance.now()
    const f = (now: number): void => {
      if (this.tw !== id) return
      const e = Math.min(1, (now - t0) / 300)
      const s = ease(e)
      this.v = {
        x: a.x + (to.x - a.x) * s,
        y: a.y + (to.y - a.y) * s,
        k: a.k + (to.k - a.k) * s,
      }
      this.emit()
      if (e < 1) requestAnimationFrame(f)
    }
    requestAnimationFrame(f)
  }
}

/** The view that shows a box (drawing coordinates) whole in a w x h view, leaving `right` pixels free for the panel. */
export function fitView(b: { x: number; y: number; width: number; height: number }, w: number, h: number, right = 0): View {
  const pad = 30
  const ww = w - right
  const k = Math.max(0.25, Math.min(1.35, (ww - pad * 2) / Math.max(b.width, 1), (h - pad * 2) / Math.max(b.height, 1)))
  return {
    k,
    x: ww / 2 - (b.x + b.width / 2) * k,
    y: h / 2 - (b.y + b.height / 2) * k,
  }
}
