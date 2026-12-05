/** junkIn(container): the junk-text scanner behind the route gate (__tests__/route-junk-gate.test.tsx) and the e2e route gate.
 *
 *  It reads what a person would READ on the page and reports the strings that mean a value was never formatted:
 *    [object Object]               an object put in a template string (the Vault breadcrumb once read "[object Object] / [object Object]")
 *    undefined / null / NaN / Infinity   a text node that is exactly one of them, or NaN / undefined anywhere in a sentence
 *    Invalid Date                  a date that did not parse
 *    $null, null%                  a money or percent figure with nothing behind it
 *    raw markdown                  `# Heading`, a `| --- |` table rule or `**bold**` in visible text: markdown must be rendered
 *                                  (components/chat/markdown.tsx), never printed
 *
 *  It skips `pre, code, textarea, input, [data-raw]` (real JSON may hold `null`, a code sample may hold `undefined`), plus
 *  script/style. A bare word like "null" inside a sentence ("the null hypothesis") is NOT junk. Test-only: src/test/ is outside the
 *  production tree, so nothing here ships. Pure DOM reads; it changes nothing. */

/** Elements whose text is allowed to look like junk (raw data, code, form values). */
export const RAW_SELECTOR = 'pre, code, textarea, input, [data-raw], script, style, noscript'

/** Attributes a person reads or hears (a tooltip, a screen reader name), so an object stringified into one is junk too. */
const READ_ATTRS = ['aria-label', 'title', 'placeholder', 'alt']

const EXACT = new Set(['undefined', 'null', 'NaN', 'Infinity', '-Infinity'])

const PATTERNS: Array<[kind: string, test: RegExp]> = [
  ['[object Object]', /\[object \w+\]/],
  ['NaN', /\bNaN\b/],
  ['undefined', /\bundefined\b/],
  ['Invalid Date', /Invalid Date/],
  ['null figure', /\$null\b|\bnull%/],
  ['raw markdown heading', /^\s*#{1,6}\s+\S/],
  ['raw markdown table', /\|\s*:?-{3,}:?\s*\|/],
  ['raw markdown bold', /\*\*[^*\s][^*]*\*\*/],
]

function clip(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > 60 ? `${one.slice(0, 57)}...` : one
}

/** One finding per offending text node or attribute: `<kind>: "<what was read>"`. An empty array is a clean page. */
export function junkIn(container: ParentNode): string[] {
  const found: string[] = []
  const scope = container as Element | Document
  const walker = (scope.ownerDocument ?? (scope as Document)).createTreeWalker(scope as Node, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    if (text.trim() === '') continue
    if (node.parentElement?.closest(RAW_SELECTOR)) continue
    if (EXACT.has(text.trim())) {
      found.push(`${text.trim()}: "${clip(text)}"`)
      continue
    }
    for (const [kind, test] of PATTERNS) {
      if (test.test(text)) found.push(`${kind}: "${clip(text)}"`)
    }
  }
  const all = container.querySelectorAll('*')
  for (const el of Array.from(all)) {
    if (el.closest(RAW_SELECTOR)) continue
    for (const attr of READ_ATTRS) {
      const v = el.getAttribute(attr)
      if (v && /\[object \w+\]|\bundefined\b|\bNaN\b/.test(v)) found.push(`${attr}: "${clip(v)}"`)
    }
  }
  return found
}
