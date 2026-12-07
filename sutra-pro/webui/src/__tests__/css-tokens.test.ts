/** COLOURS COME FROM tokens.css: a ratchet on the colour literals every other stylesheet still carries.
 *
 *  AGENTS.md: "Take colours, sizes and type from webui/src/styles/tokens.css, in both themes". A hex or rgb()/hsl() literal in a screen
 *  sheet is one colour that does not follow the theme. Most of the old sheets still hold some, so this is a RATCHET, not a ban:
 *  `css-token-baseline.json` (beside this test) records, per stylesheet, how many literals it holds today.
 *    - a sheet with MORE literals than recorded fails (use a token: var(--blue), var(--accent-fg), color-mix(in srgb, var(--x) 50%, transparent));
 *    - a sheet with FEWER fails too: lower its number (delete its line at 0), so the baseline can only shrink;
 *    - a sheet with literals and no line fails (a new sheet starts at 0).
 *  A literal inside a comment, a selector (`#root`) or tokens.css itself does not count. The scanner tests below seed offenders, so a
 *  loosened scanner goes red. */
import { describe, expect, it } from 'vitest'
import baseline from './css-token-baseline.json'

const LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/g

/** The colour literals in the declarations of one stylesheet (comments and selectors left out). */
export function colourLiterals(css: string): string[] {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: string[] = []
  for (const m of flat.matchAll(/\{([^{}]*)\}/g)) out.push(...(m[1].match(LITERAL) ?? []))
  return out
}

const raw = import.meta.glob('../**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const sheets: Record<string, string> = {}
for (const [key, css] of Object.entries(raw)) sheets[key.slice(3)] = css

const counts = (files: Record<string, string>): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const [file, css] of Object.entries(files)) {
    if (file === 'styles/tokens.css') continue
    const n = colourLiterals(css).length
    if (n > 0) out[file] = n
  }
  return out
}

describe('colours come from tokens.css: the literal count of a sheet can only shrink', () => {
  it('reads the real stylesheets, tokens.css included (a gate that scans nothing proves nothing)', () => {
    expect(Object.keys(sheets).length).toBeGreaterThan(40)
    expect(colourLiterals(sheets['styles/tokens.css']).length).toBeGreaterThan(50)
    expect(Object.keys(baseline).length).toBeGreaterThan(0)
  })

  it('has no NEW colour literal outside tokens.css (use a token)', () => {
    const now = counts(sheets)
    const more = Object.entries(now)
      .filter(([file, n]) => n > ((baseline as Record<string, number>)[file] ?? 0))
      .map(([file, n]) => `${file}: ${n} literal(s), baseline ${(baseline as Record<string, number>)[file] ?? 0}`)
    expect(more).toEqual([])
  })

  it('has no STALE baseline line: a sheet that dropped literals lowers its number (0 deletes the line)', () => {
    const now = counts(sheets)
    const stale = Object.entries(baseline as Record<string, number>)
      .filter(([file, n]) => (now[file] ?? 0) < n)
      .map(([file, n]) => `${file}: baseline ${n}, now ${now[file] ?? 0}`)
    expect(stale).toEqual([])
  })

  it('has no baseline line for a sheet that does not exist', () => {
    expect(Object.keys(baseline).filter((file) => !(file in sheets))).toEqual([])
  })
})

describe('the scanner itself (so the gate cannot go quietly blind)', () => {
  it('counts hex, rgb, rgba, hsl and hsla in declarations', () => {
    expect(colourLiterals('.a { color: #fff; background: #1a1510cc; border-color: #abc }')).toEqual(['#fff', '#1a1510cc', '#abc'])
    expect(colourLiterals('.a { background: rgba(0, 0, 0, 0.2); color: rgb(1,2,3); fill: hsl(10 20% 30%); stroke: hsla(1,2%,3%,.5) }')).toHaveLength(4)
    expect(colourLiterals('@media (hover: none) { .a { color: #fff } }')).toEqual(['#fff'])
    expect(colourLiterals('.a { box-shadow: 0 0 0 2px #000, 0 1px #fff }')).toEqual(['#000', '#fff'])
  })

  it('leaves tokens, comments, id selectors and non-colour values alone', () => {
    expect(colourLiterals('.a { color: var(--accent-fg); background: color-mix(in srgb, var(--blue) 50%, transparent) }')).toEqual([])
    expect(colourLiterals('/* was #fff and rgba(0,0,0,.5) */ .a { color: var(--ink) }')).toEqual([])
    expect(colourLiterals('#root { height: 100% } #abc123 .x { top: 0 }')).toEqual([])
    expect(colourLiterals('.a { grid-template-columns: repeat(2, 1fr); transform: translate(1px) }')).toEqual([])
  })

  it('counts per sheet and skips tokens.css', () => {
    expect(counts({ 'styles/tokens.css': ':root { --a: #fff }', 'styles/x.css': '.a { color: #fff; background: #000 }', 'styles/y.css': '.a { color: red }' })).toEqual({
      'styles/x.css': 2,
    })
  })
})
