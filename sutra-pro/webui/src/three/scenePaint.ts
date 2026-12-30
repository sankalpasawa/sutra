/** The colours of the theme for whatever paints on a canvas: a canvas knows no `var(--card)` and no `color-mix(...)`. */
export interface Colours {
  /** A CSS colour (maybe a var() or a color-mix()) as a canvas colour; '' for `none`. */
  of: (css: string) => string
  font: string
  dispose: () => void
}

/** Resolve CSS colours against the document as it is NOW (the theme on <html>). The probe is an invisible element in the page. */
export function colourResolver(): Colours {
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;height:0'
  document.body.appendChild(probe)
  const cache = new Map<string, string>()
  const of = (css: string): string => {
    if (css === '' || css === 'none') return ''
    const hit = cache.get(css)
    if (hit !== undefined) return hit
    probe.style.color = ''
    probe.style.color = css
    const out = probe.style.color === '' ? '' : getComputedStyle(probe).color
    cache.set(css, out)
    return out
  }
  const body = getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim()
  return { of, font: body !== '' ? body : 'system-ui, sans-serif', dispose: () => probe.remove() }
}
