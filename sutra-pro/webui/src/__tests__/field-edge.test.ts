/** THE EDGE OF A BOX YOU WRITE IN IS SEEN AT REST (D576, old issue 155: "the text input area has no visible boundary in its default state").
 *
 *  The chat composer's border was --line-2 on a --surface fill: 1.57:1 in the light theme and 1.48:1 in the dark one (the numbers of the issue, reproduced below), under
 *  the 3:1 WCAG 1.4.11 asks of a control's boundary. The rule now is: every box listed in the layout audit's `fieldBoxes` (config.mjs: the chat composer, the Start and
 *  New project composer, the Asha dialogue's make box, the empty team's ask box, the Attention answer box and its Start-from box, the answer field of a decision card) has the resting border
 *  `1px solid var(--field-edge)`, and --field-edge is 3:1 or more on --bg, --surface and --surface-2 in the light theme and in BOTH dark blocks of tokens.css.
 *
 *  Two proofs of one rule. This file judges the TOKENS and the sheets as written (it fails the moment a sheet gives a box another border, or a theme gives the token a
 *  weaker colour); the layout audit's R18 judges the colours the browser PAINTS on every audited page (it fails when a later rule overrides the border). The contrast
 *  helper is the audit's own (scripts/layout/rules.mjs), so the two cannot disagree on a number. */
import { describe, expect, it } from 'vitest'
import config from '../../scripts/layout/config.mjs'
import { contrastRatio } from '../../scripts/layout/rules.mjs'
import tokensCss from '../styles/tokens.css?raw'

const squash = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

/** Every `selector { declarations }` leaf (an @media block's inner rules come back as their own leaves). */
function leaves(css: string): { selectors: string[]; decls: [string, string][] }[] {
  const out: { selectors: string[]; decls: [string, string][] }[] = []
  for (const m of squash(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls: [string, string][] = []
    for (const part of m[2]!.split(';')) {
      const i = part.indexOf(':')
      if (i > 0) decls.push([part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim()])
    }
    out.push({ selectors: m[1]!.split(',').map((s) => s.trim()), decls })
  }
  return out
}

/** The custom properties one selector of tokens.css declares (all its blocks, later ones win). */
function tokensOf(css: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const leaf of leaves(css)) {
    if (!leaf.selectors.includes(selector)) continue
    for (const [prop, value] of leaf.decls) if (prop.startsWith('--')) out[prop] = value
  }
  return out
}

const LIGHT = tokensOf(tokensCss, ':root')
const DARK_MEDIA = { ...LIGHT, ...tokensOf(tokensCss, ":root:not([data-theme='light'])") }
const DARK_ATTR = { ...LIGHT, ...tokensOf(tokensCss, ":root[data-theme='dark']") }
const THEMES: [string, Record<string, string>][] = [
  ['light', LIGHT],
  ['dark (prefers-color-scheme)', DARK_MEDIA],
  ['dark (data-theme)', DARK_ATTR],
]
/** What a box a message is written in can sit on: the page, a card, a pane. */
const SURFACES = ['--bg', '--surface', '--surface-2'] as const

const raw = import.meta.glob('../**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const sheets: Record<string, string> = {}
for (const [key, css] of Object.entries(raw)) sheets[key.slice(3)] = css

/** Every `border` / `border-color` / `border-width` / `border-style` declaration of the rules whose selector list holds exactly `selector`, as "sheet: value". */
export function borderDeclarations(files: Record<string, string>, selector: string): string[] {
  const found: string[] = []
  for (const [file, css] of Object.entries(files)) {
    for (const leaf of leaves(css)) {
      if (!leaf.selectors.includes(selector)) continue
      for (const [prop, value] of leaf.decls) if (/^border(-color|-width|-style)?$/.test(prop)) found.push(`${file}: ${prop}: ${value}`)
    }
  }
  return found
}

describe('the helper is the audit\'s, and it reproduces the numbers old issue 155 measured', () => {
  it('--line-2 on --surface is 1.57:1 in the light theme and 1.48:1 in the dark one: the faint edge', () => {
    expect(contrastRatio(LIGHT['--line-2']!, LIGHT['--surface']!)!.toFixed(2)).toBe('1.57')
    expect(contrastRatio(DARK_ATTR['--line-2']!, DARK_ATTR['--surface']!)!.toFixed(2)).toBe('1.48')
    expect(contrastRatio(LIGHT['--line-2']!, LIGHT['--surface-2']!)!.toFixed(2)).toBe('1.45')
    expect(contrastRatio(DARK_ATTR['--line-2']!, DARK_ATTR['--surface-2']!)!.toFixed(2)).toBe('1.41')
  })
})

describe('--field-edge is 3:1 or more on every surface, in every theme block', () => {
  it.each(THEMES)('%s', (_name, set) => {
    expect(set['--field-edge'], 'tokens.css declares --field-edge here').toMatch(/^#[0-9a-f]{6}$/)
    const ratios = SURFACES.map((s) => [s, contrastRatio(set['--field-edge']!, set[s]!)] as const)
    for (const [surface, ratio] of ratios) expect(ratio, `--field-edge on ${surface} (${set[surface]})`).toBeGreaterThanOrEqual(3)
  })

  it('the two dark blocks agree (the media query for "no choice made" and the manual toggle)', () => {
    expect(DARK_MEDIA['--field-edge']).toBe(DARK_ATTR['--field-edge'])
    expect(DARK_ATTR['--field-edge']).not.toBe(LIGHT['--field-edge'])
  })
})

describe('every box a message is written in takes that border at rest', () => {
  it('names the boxes the layout audit measures, and the sheets exist (a gate that scans nothing proves nothing)', () => {
    expect(config.fieldBoxes.length).toBeGreaterThanOrEqual(7)
    expect(Object.keys(sheets).length).toBeGreaterThan(40)
  })

  it.each(config.fieldBoxes)('%s: its rule says border: 1px solid var(--field-edge), and no other rule of that selector says another border', (selector) => {
    const found = borderDeclarations(sheets, selector)
    expect(found.length, `a rule for ${selector} with a border`).toBeGreaterThan(0)
    for (const f of found) expect(f, selector).toMatch(/: border: 1px solid var\(--field-edge\)$/)
  })
})

describe('the scanner itself (so the gate cannot go quietly blind)', () => {
  it('finds a border of exactly the selector, in a list, and in a block of an @media, and ignores other selectors', () => {
    const css = '.a, .b { border: 1px solid var(--line-2) } @media (max-width: 600px) { .a { border-color: red } } .a:focus { border-color: var(--accent) } .ab { border: 0 }'
    expect(borderDeclarations({ 'x.css': css }, '.a')).toEqual(['x.css: border: 1px solid var(--line-2)', 'x.css: border-color: red'])
    expect(borderDeclarations({ 'x.css': css }, '.b')).toEqual(['x.css: border: 1px solid var(--line-2)'])
    expect(borderDeclarations({ 'x.css': css }, '.c')).toEqual([])
  })
  it('reads the tokens of a block, the later declaration winning', () => {
    expect(tokensOf(':root { --a: #111; --b: #222 } :root { --a: #333 } .x { --a: #444 }', ':root')).toEqual({ '--a': '#333', '--b': '#222' })
  })
})
