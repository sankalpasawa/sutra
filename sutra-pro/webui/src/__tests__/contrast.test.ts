/** What is written can be read, and the edge of what is filled in can be seen (WCAG 1.4.3 and 1.4.11): the colours of tokens.css on every ground they
 *  stand on, in light and in both dark blocks, and the rules of the kit that take them. */
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../../scripts/layout/rules.mjs'
import kit from '../styles/kit.css?raw'
import tokens from '../styles/tokens.css?raw'

type Tokens = Record<string, string>
const read = (css: string): Tokens => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6,8});/g)].map((m) => [m[1]!, m[2]!]))
const from = (selector: string): string => {
  const at = tokens.indexOf(`${selector} {`)
  return tokens.slice(at, tokens.indexOf('}', at))
}
const LIGHT = read(from(':root'))
const THEMES: [string, Tokens][] = [
  ['light', LIGHT],
  ['dark, as the computer says', { ...LIGHT, ...read(from(":root:not([data-theme='light'])")) }],
  ['dark, picked', { ...LIGHT, ...read(from(":root[data-theme='dark']")) }],
]

const parts = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
/** A veil on a ground, as it is painted. */
function painted(veil: string, ground: string): string {
  const a = parseInt(veil.slice(7) || 'ff', 16) / 255
  const under = parts(ground)
  return `#${parts(veil).map((v, i) => Math.round(v * a + under[i]! * (1 - a)).toString(16).padStart(2, '0')).join('')}`
}

const grounds = (t: Tokens): [string, string][] => [
  ...['--bg', '--card', '--sel', '--msg', '--pop'].map((g): [string, string] => [g, t[g]!]),
  ['--faint on a card', painted(t['--faint']!, t['--card']!)],
  ['--badbg on a card', painted(t['--badbg']!, t['--card']!)],
]
const rule = (selector: string): string => {
  const at = kit.indexOf(`\n${selector} {`)
  return at < 0 ? '' : kit.slice(at, kit.indexOf('}', at))
}

describe.each(THEMES)('%s', (_name, t) => {
  it.each(['--fg', '--fg2', '--muted', '--ok', '--warn', '--bad', '--link'])('%s is 4.5:1 or more wherever words stand', (word) => {
    for (const [name, ground] of grounds(t)) expect(contrastRatio(t[word]!, ground), `${word} on ${name}`).toBeGreaterThanOrEqual(4.5)
  })
  it('the words of the blue button too', () => {
    expect(contrastRatio(t['--primary-fg']!, t['--primary']!)).toBeGreaterThanOrEqual(4.5)
  })
  it('the knob of a switch that is off is seen on its track', () => {
    expect(contrastRatio(t['--knob']!, t['--field-edge']!)).toBeGreaterThanOrEqual(3)
  })
})

it('the blue button gets darker under the pointer, never lighter', () => {
  expect(rule(".btn.primary:hover:not(:disabled, [aria-disabled='true'])")).toContain('background: var(--primary-hover)')
  expect(tokens).toMatch(/--primary-hover: color-mix\(in srgb, var\(--primary\) [1-9]\d%, #000000\);/)
})

it.each(['.k-in', '.k-find input', '.k-sl select'])('%s has the edge of a field, 3:1', (field) => {
  expect(rule(field)).toContain('border: 1px solid var(--field-edge)')
})

it('a switch that is off has it as its track', () => {
  expect(rule('.k-sw input')).toContain('background: var(--field-edge)')
})

it('a row of a menu that is off is dim, and the reason under its name is not', () => {
  expect(rule(".k-mi[aria-disabled='true']")).not.toContain('opacity')
  expect(rule(".k-mi[aria-disabled='true']")).toContain('color: var(--idle)')
  expect(rule('.k-mi small')).toContain('color: var(--muted)')
})
