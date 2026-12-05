// @vitest-environment node
import { validateBaseline } from '../../scripts/layout/baseline.mjs'

// The webui has no @types/node (and the audit adds no dependency), so the Node built-ins are loaded untyped.
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await load('node:fs')
const { fileURLToPath } = await load('node:url')

/** The layout audit's baseline (scripts/layout/baseline.json): the findings it accepts today. The brief leaves it EMPTY
 *  and debt may only shrink, so this file must stay `[]`; the runner's subtraction and "an entry that no longer fires
 *  fails" are proven in layout-rules.test.ts (applyBaseline) and, against a real browser, by `npm run test:layout:selftest`. */

const file = fileURLToPath(new URL('../../scripts/layout/baseline.json', import.meta.url))
const entry = { route: '/vault', rule: 'junk-text', selector: 'span.crumb', reason: 'crumb prints an object', task: 'Q-JUNK' }

describe('baseline.json', () => {
  const baseline = JSON.parse(readFileSync(file, 'utf8'))

  it('is well formed', () => {
    expect(validateBaseline(baseline)).toEqual([])
  })

  it('is empty: every layout finding has been fixed, none is accepted as debt', () => {
    expect(baseline).toEqual([])
  })
})

describe('validateBaseline', () => {
  it('accepts a complete entry', () => {
    expect(validateBaseline([entry])).toEqual([])
  })

  it('wants route, rule, selector, reason and task on every entry', () => {
    for (const field of ['route', 'rule', 'selector', 'reason', 'task'] as const) {
      expect(validateBaseline([{ ...entry, [field]: '' }]), field).toEqual([`entry 0 has no ${field}`])
      const { [field]: _gone, ...rest } = entry
      void _gone
      expect(validateBaseline([rest]), field).toContain(`entry 0 has no ${field}`)
    }
  })

  it('rejects a rule that does not exist, a non-route, an unknown field, a duplicate and a non-array', () => {
    expect(validateBaseline([{ ...entry, rule: 'no-such-rule' }])).toEqual(['entry 0 names rule "no-such-rule", which does not exist'])
    expect(validateBaseline([{ ...entry, route: 'vault' }])).toEqual(['entry 0 route "vault" is not a hash route'])
    expect(validateBaseline([{ ...entry, owner: 'me' }])).toEqual(['entry 0 has an unknown field owner'])
    expect(validateBaseline([entry, entry])).toEqual(['entry 1 repeats /vault|junk-text|span.crumb'])
    expect(validateBaseline({})).toEqual(['baseline.json must be a JSON array'])
    expect(validateBaseline([null])).toEqual(['entry 0 is not an object'])
  })
})
