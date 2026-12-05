/** The junk-text scanner proves itself: a table of strings it must flag and strings it must leave alone. A scanner that cannot
 *  fail makes the route gate (route-junk-gate.test.tsx) and the e2e route gate meaningless, so this is the gate's own gate. */
import { describe, expect, it } from 'vitest'
import { junkIn } from '../test/junkText'

/** A page whose body is `html`. (Test markup only: the scanner reads what a person would read.) */
function page(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  return root
}

describe('junkIn flags what a person should never read', () => {
  it.each([
    ['an object in a template string', '<p>Web Design / [object Object] / identity</p>', '[object Object]'],
    ['the whole breadcrumb of the Vault bug', '<nav>[object Object] / [object Object] / departments/web/runs/r1/report.md</nav>', '[object Object]'],
    ['a bare null', '<span>null</span>', 'null'],
    ['a bare undefined', '<span>undefined</span>', 'undefined'],
    ['a bare NaN', '<span>NaN</span>', 'NaN'],
    ['a bare Infinity', '<span>Infinity</span>', 'Infinity'],
    ['NaN%', '<p>Progress NaN%</p>', 'NaN'],
    ['$NaN', '<p>Spent $NaN</p>', 'NaN'],
    ['Invalid Date', '<time>Invalid Date</time>', 'Invalid Date'],
    ['undefined / undefined', '<p>undefined / undefined</p>', 'undefined'],
    ['$null', '<p>Budget $null</p>', 'null figure'],
    ['null%', '<p>null% of the way</p>', 'null figure'],
    ['a markdown heading', '<p># J2 run report</p>', 'raw markdown heading'],
    ['a markdown table rule', '<p>| Agent | Turns |\n| --- | --- |</p>', 'raw markdown table'],
    ['markdown bold', '<p>**Outcome:** Paused</p>', 'raw markdown bold'],
  ])('%s', (_what, html, kind) => {
    const found = junkIn(page(html))
    expect(found.length).toBeGreaterThan(0)
    expect(found.some((f) => f.startsWith(`${kind}:`))).toBe(true)
  })

  it('an object stringified into a tooltip or a screen-reader name', () => {
    expect(junkIn(page('<button aria-label="Open [object Object]">x</button>'))).toHaveLength(1)
    expect(junkIn(page('<span title="undefined">x</span>'))).toHaveLength(1)
  })

  it('reports each finding with what was read, clipped', () => {
    const found = junkIn(page(`<p>[object Object] ${'x'.repeat(200)}</p>`))
    expect(found).toHaveLength(1)
    expect(found[0].length).toBeLessThan(100)
  })
})

describe('junkIn leaves honest text and raw data alone', () => {
  it.each([
    ['the word null inside a sentence', '<p>the null hypothesis</p>'],
    ['a name that contains the letters', '<p>Nancy, Nana and Nanette</p>'],
    ['an ordinary breadcrumb', '<nav>Web Design / Take the decisions for me / identity</nav>'],
    ['rendered markdown (a heading, a table, a list)', '<h1>J2 run report</h1><table><tr><th>Agent</th></tr><tr><td>identity</td></tr></table><ul><li>first item</li></ul>'],
    ['JSON inside <pre>', '<pre>{"filing": null, "x": undefined, "n": NaN}</pre>'],
    ['code that mentions undefined', '<code>if (x === undefined) return null</code>'],
    ['a textarea holding NaN', '<textarea>NaN</textarea>'],
    ['an element marked as raw data', '<div data-raw>[object Object] null</div>'],
    ['a money figure and a percent', '<p>$20 budget, 20% of the way</p>'],
    ['an empty page', ''],
  ])('%s', (_what, html) => {
    expect(junkIn(page(html))).toEqual([])
  })

  it('the raw skip is per element: junk beside a <pre> is still found', () => {
    expect(junkIn(page('<pre>null</pre><p>NaN</p>'))).toHaveLength(1)
  })
})
