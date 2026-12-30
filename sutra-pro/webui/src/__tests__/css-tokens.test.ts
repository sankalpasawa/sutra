/** COLOURS COME FROM tokens.css: a ratchet on the colour literals every other stylesheet still carries.
 *
 *  AGENTS.md: "Take colours, sizes and type from webui/src/styles/tokens.css, in both themes". A hex or rgb()/hsl() literal in a screen
 *  sheet is one colour that does not follow the theme. Most of the old sheets still hold some, so this is a RATCHET, not a ban:
 *  `css-token-baseline.json` (beside this test) records, per stylesheet, how many literals it holds today.
 *    - a sheet with MORE literals than recorded fails (use a token: var(--link), var(--primary-fg), color-mix(in srgb, var(--x) 50%, transparent));
 *    - a sheet with FEWER fails too: lower its number (delete its line at 0), so the baseline can only shrink;
 *    - a sheet with literals and no line fails (a new sheet starts at 0).
 *  A literal inside a comment, a selector (`#root`) or tokens.css itself does not count. The scanner tests below seed offenders, so a
 *  loosened scanner goes red.
 *
 *  WHAT IS LEFT IN THE BASELINE IS DATA, NOT DEBT (D577): the picture of a look. `DATA_DRIVEN` below names each such sheet, the custom
 *  properties its literals may be the value of, and why. It is the only way a sheet stays in the baseline. */
import { describe, expect, it } from 'vitest'
import baseline from './css-token-baseline.json'

/** Where colours are written: the tokens of the design, and the old names that sheets of pages in the old look still read. */
const TOKENS = ['styles/tokens.css', 'styles/tokens-old.css']

const LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/g

/** The sheets whose colour literals are data by design (D577), with the custom properties they may be the value of and the reason. */
const DATA_DRIVEN: Record<string, { properties: RegExp; reason: string }> = {
  'styles/settings-look.css': {
    properties: /^--m-(bg|line|fg|soft)$/,
    reason: 'D896: the small pictures of the light and the dark look in Settings show the look they stand for, whichever one is on',
  },
}

/** Every `property: value` declaration of a stylesheet whose value holds a colour literal (comments left out), as [property, value]. */
export function literalDeclarations(css: string): [string, string][] {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: [string, string][] = []
  for (const m of flat.matchAll(/\{([^{}]*)\}/g)) {
    for (const part of m[1].split(';')) {
      const i = part.indexOf(':')
      if (i > 0 && (part.slice(i + 1).match(LITERAL) ?? []).length > 0) out.push([part.slice(0, i).trim(), part.slice(i + 1).trim()])
    }
  }
  return out
}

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
    if (TOKENS.includes(file)) continue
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

describe('the literals that are left are data, by decision', () => {
  it('keeps only data-driven sheets in the baseline: a sheet with a literal that is chrome has to use a token, not get a line', () => {
    expect(Object.keys(baseline).sort()).toEqual(Object.keys(DATA_DRIVEN).sort())
    for (const [file, { reason }] of Object.entries(DATA_DRIVEN)) expect(reason, file).toMatch(/^D\d+: /)
  })

  it.each(Object.keys(DATA_DRIVEN))('%s: every literal is the value of a custom property that is data, and nothing else in it is a literal', (file) => {
    const { properties } = DATA_DRIVEN[file]
    const decls = literalDeclarations(sheets[file])
    expect(decls.reduce((n, [, value]) => n + (value.match(LITERAL) ?? []).length, 0)).toBe((baseline as Record<string, number>)[file])
    const strangers = decls.filter(([prop]) => !properties.test(prop)).map(([prop, value]) => `${prop}: ${value}`)
    expect(strangers).toEqual([])
  })

  it('keeps the chrome that looks like a literal in tokens.css: a scrim, and the thumb of a switch', () => {
    expect(sheets['styles/tokens.css']).toMatch(/--scrim: #/)
    expect(sheets['styles/tokens.css']).toMatch(/--knob: #/)
    expect(sheets['components/ui/dialog.css']).toContain('var(--scrim)')
    expect(sheets['styles/kit.css']).toContain('var(--knob)')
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
    expect(colourLiterals('.a { color: var(--primary-fg); background: color-mix(in srgb, var(--link) 50%, transparent) }')).toEqual([])
    expect(colourLiterals('/* was #fff and rgba(0,0,0,.5) */ .a { color: var(--fg) }')).toEqual([])
    expect(colourLiterals('#root { height: 100% } #abc123 .x { top: 0 }')).toEqual([])
    expect(colourLiterals('.a { grid-template-columns: repeat(2, 1fr); transform: translate(1px) }')).toEqual([])
  })

  it('names the property of each literal (so a literal that is not data is told apart)', () => {
    expect(literalDeclarations('.team { --m-bg: #3d5a80; --m-fg: #e8b48f; color: #fff; padding: 4px } /* --x: #000 */ .b { background: rgba(0, 0, 0, 0.2) }')).toEqual([
      ['--m-bg', '#3d5a80'],
      ['--m-fg', '#e8b48f'],
      ['color', '#fff'],
      ['background', 'rgba(0, 0, 0, 0.2)'],
    ])
    expect(DATA_DRIVEN['styles/settings-look.css'].properties.test('--m-line')).toBe(true)
    expect(DATA_DRIVEN['styles/settings-look.css'].properties.test('color')).toBe(false)
    expect(DATA_DRIVEN['styles/settings-look.css'].properties.test('--primary')).toBe(false)
  })

  it('counts per sheet and skips tokens.css', () => {
    expect(counts({ 'styles/tokens.css': ':root { --a: #fff }', 'styles/x.css': '.a { color: #fff; background: #000 }', 'styles/y.css': '.a { color: red }' })).toEqual({
      'styles/x.css': 2,
    })
  })
})
