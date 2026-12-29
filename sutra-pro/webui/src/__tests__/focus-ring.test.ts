/** ONE FOCUS RING: a keyboard-focused control rings in the accent, from the `--ring` tokens, and nowhere in another colour.
 *
 *  a11y.css holds the one global ring (`outline: var(--ring)`; --ring = 2px solid var(--primary), --ring-offset = 2px). A class selector
 *  out-ranks that bare `:focus-visible`, so a screen rule that sets its own `outline: 2px solid var(--link)` rings blue and the app has
 *  two ring colours. This test reads every stylesheet under src/ and fails on a `:focus` / `:focus-visible` / `:focus-within` rule that
 *    - declares an `outline` that is not `none`, `0` or `var(--ring)` (a hand-written colour or width), or any `outline-color`, or
 *    - colours the focus state (outline, border colour, box-shadow, stroke, fill) with `--link` (the accent is the one focus colour).
 *  It does not read hover rules, and a rule that removes the ring on purpose (`outline: none`) stays allowed.
 *
 *  KNOWN is the debt the gate was added with. It can only SHRINK: a new offence fails, and an entry whose offence is gone fails too
 *  ("delete it"). It is empty now (W2-HYGIENE removed the last four blue rings of the project pages): the accent is the one focus colour,
 *  and a screen that needs its own offset (an inset ring inside a box that clips) writes `outline: var(--ring)` and its own offset.
 *  The scanner tests below seed offenders, so a loosened scanner goes red. */
import { describe, expect, it } from 'vitest'

/** The colour-bearing declarations a focus rule may not point at --link. */
const FOCUS_COLOUR_PROPS = /^(outline|outline-color|border|border-color|border-[a-z]+-color|box-shadow|stroke|fill|background|background-color|color)$/

/** CSS with comments gone and whitespace squashed. */
function squash(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
}

/** Every `selector { declarations }` leaf (an @media block's inner rules come back as their own leaves). */
function leaves(css: string): { selector: string; decls: [string, string][] }[] {
  const out: { selector: string; decls: [string, string][] }[] = []
  for (const m of squash(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls: [string, string][] = []
    for (const part of m[2].split(';')) {
      const i = part.indexOf(':')
      if (i > 0) decls.push([part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim()])
    }
    out.push({ selector: m[1].trim(), decls })
  }
  return out
}

/** The offences of one stylesheet: "<selector> { <declaration> }" per bad focus declaration. */
export function focusOffences(css: string): string[] {
  const found: string[] = []
  for (const { selector, decls } of leaves(css)) {
    if (!/:focus(-visible|-within)?\b/.test(selector)) continue
    for (const [prop, value] of decls) {
      const bad =
        (prop === 'outline' && !/^(none|0|var\(--ring\))$/.test(value)) ||
        prop === 'outline-color' ||
        (FOCUS_COLOUR_PROPS.test(prop) && /var\(--link\b/.test(value))
      if (bad) found.push(`${selector} { ${prop}: ${value} }`)
    }
  }
  return found
}

/** Offences that existed when the gate was added (file under src/ -> how many). None are left. */
const KNOWN: Record<string, number> = {}

const raw = import.meta.glob('../**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const sheets: Record<string, string> = {}
for (const [key, css] of Object.entries(raw)) sheets[key.slice(3)] = css

describe('one keyboard focus ring: the accent, from the --ring tokens', () => {
  it('reads the real stylesheets, the global ring included (a gate that scans nothing proves nothing)', () => {
    expect(Object.keys(sheets).length).toBeGreaterThan(40)
    expect(sheets['styles/a11y.css']).toContain('outline: var(--ring)')
    expect(sheets['styles/rawchat.css']).toContain('.rc-row:focus-visible')
    expect(sheets['styles/tokens.css']).toContain('--ring: 2px solid var(--primary)')
  })

  it('has no NEW offence: every focus rule outside KNOWN rings with var(--ring) or not at all', () => {
    const fresh: string[] = []
    for (const [file, css] of Object.entries(sheets)) {
      const offences = focusOffences(css)
      if (offences.length > (KNOWN[file] ?? 0)) fresh.push(`${file}: ${offences.join(' | ')}`)
    }
    expect(fresh, 'use `outline: var(--ring)` (and --primary for a focused field border); never --link').toEqual([])
  })

  it('has no STALE entry: every KNOWN offence still exists (delete the entry once the sheet is fixed)', () => {
    const stale = Object.entries(KNOWN)
      .filter(([file, n]) => focusOffences(sheets[file] ?? '').length !== n)
      .map(([file, n]) => `${file}: expected ${n}, found ${focusOffences(sheets[file] ?? '').length}`)
    expect(stale).toEqual([])
  })

  it('the two project-page controls that ring INSIDE their box keep the token ring and their inset (an outset ring would be cut off there)', () => {
    const declared = (file: string, selector: string): Record<string, string> =>
      Object.fromEntries(leaves(sheets[file]).find((l) => l.selector === selector)?.decls ?? [])
    expect(declared('screens/project/agent-strip.css', '.agent-card .ac-see:focus-visible')).toEqual({ outline: 'var(--ring)', 'outline-offset': '-2px' })
    expect(declared('screens/project/agent-view.css', '.av-step:focus-visible')).toEqual({ outline: 'var(--ring)', 'outline-offset': '-2px' })
  })

})

describe('the scanner itself (so the gate cannot go quietly blind)', () => {
  const one = (selector: string, decl: string): string[] => focusOffences(`${selector} { ${decl} }`)

  it('catches a hand-written ring, a coloured outline and a blue focus colour', () => {
    expect(one('.x:focus-visible', 'outline: 2px solid var(--link); outline-offset: 1px')).toEqual([
      '.x:focus-visible { outline: 2px solid var(--link) }',
    ])
    expect(one('.x:focus-visible', 'outline: 2px solid var(--primary)')).toHaveLength(1)
    expect(one('.x:focus', 'outline-color: red')).toHaveLength(1)
    expect(one('.x:focus-within', 'border-color: var(--link)')).toHaveLength(1)
    expect(one('.a:hover, .b:focus-visible', 'box-shadow: 0 0 0 2px var(--link)')).toHaveLength(1)
    expect(one('.x:focus-visible .shape', 'stroke: var(--link)')).toHaveLength(1)
    expect(focusOffences('@media (hover: none) { .x:focus-visible { outline: 3px dashed var(--link) } }')).toHaveLength(1)
  })

  it('leaves the token ring, a removed ring, an accent border and non-focus rules alone', () => {
    expect(one('.x:focus-visible', 'outline: var(--ring); outline-offset: -2px')).toEqual([])
    expect(one('.x:focus', 'outline: none; border-color: var(--primary)')).toEqual([])
    expect(one('.x:focus-visible', 'outline: 0')).toEqual([])
    expect(one('.x:focus-visible', 'background: var(--faint); opacity: 1')).toEqual([])
    expect(one('.x:hover', 'border-color: var(--link); outline: 2px solid var(--link)')).toEqual([])
    expect(one('.x', 'outline: 2px dashed var(--primary)')).toEqual([])
    expect(focusOffences('/* .x:focus-visible { outline: 2px solid var(--link) } */ .y { color: red }')).toEqual([])
  })
})
