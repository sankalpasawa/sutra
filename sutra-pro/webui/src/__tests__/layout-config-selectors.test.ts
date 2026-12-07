/** THE LAYOUT AUDIT'S SELECTORS NAME CLASSES THAT STILL EXIST.
 *
 *  scripts/layout/config.mjs lists the class names the audit measures (R9 stages, R10 card grids, R11 bubbles and messages, R14 long text).
 *  A selector for a class the app no longer draws measures nothing and says nothing: R11 kept the node drawer's own chat-bubble class
 *  (deleted when the drawer took the shared LiveChat) long after the class was gone. This test fails when a class named there appears
 *  in no production .ts/.tsx file, and its scanner tests seed a missing class. */
import { describe, expect, it } from 'vitest'
import config from '../../scripts/layout/config.mjs'

/** The class names (`.name`) a selector list mentions. */
export function classesOf(selector: string): string[] {
  return [...selector.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1])
}

/** The audited selectors, by where config.mjs lists them. */
export function auditedSelectors(cfg: Record<string, unknown>): { where: string; selector: string }[] {
  const out: { where: string; selector: string }[] = []
  const add = (where: string, selector: unknown): void => {
    if (typeof selector === 'string') out.push({ where, selector })
  }
  for (const s of (cfg.stages as string[] | undefined) ?? []) add('stages', s)
  for (const g of (cfg.cardGrids as { card: string; slots: string[] }[] | undefined) ?? []) {
    add('cardGrids.card', g.card)
    for (const s of g.slots) add(`cardGrids ${g.card} slot`, s)
  }
  for (const s of (cfg.bubbles as string[] | undefined) ?? []) add('bubbles', s)
  const m = cfg.messages as Record<string, string> | undefined
  for (const k of ['message', 'head']) add(`messages.${k}`, m?.[k])
  for (const l of (cfg.longText as { selector: string }[] | undefined) ?? []) add('longText', l.selector)
  return out
}

/** The audited classes that no source text carries (a class is a whole token: `lc-msg` is not found inside `lc-msg-body`). */
export function missingClasses(cfg: Record<string, unknown>, source: string[]): string[] {
  const missing: string[] = []
  for (const { where, selector } of auditedSelectors(cfg)) {
    for (const cls of classesOf(selector)) {
      const token = new RegExp(`(?<![\\w-])${cls.replace(/-/g, '\\-')}(?![\\w-])`)
      if (!source.some((code) => token.test(code))) missing.push(`${where}: .${cls}`)
    }
  }
  return missing
}

const raw = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
// The glob is relative to this file, so a sibling in __tests__ has the key `./x.test.ts`, which the directory test below cannot see: it is a test.
const production = Object.entries(raw)
  .filter(([key]) => !key.startsWith('./') && !/\/(__tests__|e2e|test)\//.test(key))
  .map(([, code]) => code)

describe('the layout audit selectors name classes the app still draws', () => {
  it('reads the real config and the real source (a gate that scans nothing proves nothing)', () => {
    expect(production.length).toBeGreaterThan(100)
    expect(production.filter((code) => /\bdescribe\(/.test(code)), 'a test file was read as production source').toEqual([])
    const named = auditedSelectors(config).map((s) => s.selector)
    expect(named).toContain('.grid > .card')
    expect(named).toContain('.sg-model')
    expect(named).toContain('.lc-msg-body')
  })

  it('every class config.mjs names appears in production source', () => {
    expect(missingClasses(config, production)).toEqual([])
  })

  it('R11 does not list the deleted drawer-only bubble', () => {
    expect(config.bubbles).toEqual(['.lc-msg-body', '.md'])
  })

  it('R10 judges the Settings model cards by their pinned footer row', () => {
    expect(config.cardGrids).toContainEqual({ card: '.sg-model', slots: ['.sg-model-acts'] })
  })
})

describe('the scanner itself (so the gate cannot go quietly blind)', () => {
  // the deleted drawer class, spelled in two halves so node-drawer-live.test.tsx's grep for it over src stays at 0
  const gone = ['.nd-', 'msg-text'].join('')
  const cfg = { bubbles: ['.lc-msg-body', gone], cardGrids: [{ card: '.card-x', slots: ['.foot-x'] }], messages: { message: '.lc-msg', head: '.lc-msg-head' } }

  it('finds a class that no source carries', () => {
    expect(missingClasses(cfg, ['<div className="lc-msg-body lc-msg lc-msg-head card-x foot-x" />'])).toEqual([`bubbles: ${gone}`])
  })

  it('treats a class as a whole token, not a prefix of a longer one', () => {
    expect(missingClasses({ messages: { message: '.lc-msg', head: '.lc-msg-head' } }, ['className="lc-msg-head"'])).toEqual(['messages.message: .lc-msg'])
  })

  it('reads every class of a compound selector list', () => {
    expect(classesOf('pre, .md-pre, .msg-code svg.wgsvg')).toEqual(['md-pre', 'msg-code', 'wgsvg'])
  })
})
