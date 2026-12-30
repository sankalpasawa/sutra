/** The parts of a page, pure (no React, no fetch). The Page tab shows the built page in a sandboxed frame, which is opaque to the app by design;
 *  the parts the owner can ask a change to come from the page's SOURCE, read as text and parsed here with `DOMParser`: a detached, inert
 *  document (no script runs, no image loads, no frame opens). Nothing of it is ever inserted into the app's DOM: a part is a title string and
 *  a kind, drawn by React as text. */
import type { StudioPart } from '../../../api/teamRun'

export type LandmarkKind = 'header' | 'nav' | 'main' | 'section' | 'footer' | 'h1' | 'h2'

export interface PageLandmark {
  /** Stable within one parse: `<kind>-<index>`. */
  id: string
  kind: LandmarkKind
  /** What the owner calls it: the part's own heading or label, else its plain name ("header", "navigation"). */
  title: string
}

/** The most parts one page lists, and the longest title: a page with hundreds of headings is not a list a person asks changes from. */
export const MAX_PARTS = 24
const MAX_TITLE = 80

const SELECTOR = 'header, nav, main, section[id], footer, h1, h2'
/** Elements whose text is code or data, never words on the page. */
const NOISE: ReadonlySet<string> = new Set(['script', 'style', 'noscript', 'template'])
const PLAIN_NAME: Record<string, string> = { header: 'header', nav: 'navigation', main: 'main content', footer: 'footer' }
const HEADINGS = new Set(['h1', 'h2'])

/** The words inside an element: text nodes only, script, style and template content left out, white space folded. */
function textOf(el: Element): string {
  let out = ''
  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) out += child.nodeValue ?? ''
      else if (child.nodeType === 1 && !NOISE.has((child as Element).tagName.toLowerCase())) walk(child)
    }
  }
  walk(el)
  return out.replace(/\s+/g, ' ').trim()
}

const clip = (s: string): string => (s.length > MAX_TITLE ? `${s.slice(0, MAX_TITLE - 1).trimEnd()}…` : s)

/** `hours-and-map` -> `Hours and map`. */
function humanise(id: string): string {
  const s = id.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return s ? s[0].toUpperCase() + s.slice(1) : ''
}

function titleOf(el: Element, kind: LandmarkKind): string {
  if (HEADINGS.has(kind)) return clip(textOf(el))
  const label = (el.getAttribute('aria-label') ?? '').replace(/\s+/g, ' ').trim()
  if (label) return clip(label)
  const heading = el.querySelector('h1, h2, h3')
  const fromHeading = heading ? textOf(heading) : ''
  if (fromHeading) return clip(fromHeading)
  if (kind === 'section') return clip(humanise(el.getAttribute('id') ?? '')) || 'section'
  return PLAIN_NAME[kind]
}

/** The landmarks of a page's HTML, in document order: `header, nav, main, section[id], footer, h1, h2`. A `main` that holds other parts is only
 *  their container and is left out; a heading that only names the landmark around it is not listed twice. Never throws: text that is not a page
 *  gives no parts. */
export function parsePageParts(source: string): PageLandmark[] {
  let doc: Document
  try {
    doc = new DOMParser().parseFromString(source, 'text/html')
  } catch {
    return []
  }
  const all = Array.from(doc.querySelectorAll(SELECTOR))
  const kept = new Set<Element>(
    all.filter((el) => {
      const tag = el.tagName.toLowerCase()
      if (HEADINGS.has(tag)) return false
      return !(tag === 'main' && all.some((o) => o !== el && o.tagName.toLowerCase() !== 'main' && el.contains(o)))
    }),
  )
  const titles = new Map<Element, string>()
  const out: PageLandmark[] = []
  for (const el of all) {
    const kind = el.tagName.toLowerCase() as LandmarkKind
    const title = titleOf(el, kind)
    if (kept.has(el)) titles.set(el, title)
    else if (HEADINGS.has(kind)) {
      let up = el.parentElement
      while (up && !kept.has(up)) up = up.parentElement
      if (!title || (up && titles.get(up) === title)) continue
    } else continue // a `main` that only holds other parts
    out.push({ id: `${kind}-${out.length}`, kind, title })
    if (out.length >= MAX_PARTS) break
  }
  return out
}

/** What the composer opens with when the owner asks for a change to one part (nothing is sent until they send it). */
export const changeDraft = (title: string): string => `On the ${title}: `
/** The same for the page as a whole, when no part is named. */
export const WHOLE_PAGE_DRAFT = 'On the page: '

/** The plan's parts that build the page, in plan order: the studio's parts of the `site` document. */
export const pageSections = (parts: readonly StudioPart[]): StudioPart[] => parts.filter((p) => p.doc === 'site')
