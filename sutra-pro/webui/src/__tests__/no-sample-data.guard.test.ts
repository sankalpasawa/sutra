/** NO SAMPLE DATA GATE — the owner's rule "no mock in the live app" and "no stale code" (D540).
 *
 *  The served app has one runtime path: the network. Sample rows and mock switches live only in tests (`src/test/`, `src/__tests__/`,
 *  `src/e2e/`). This test reads every production source file under `src/` and fails on:
 *    test-import   an import of a path through a `test/` or `data/` folder (fixtures and the old sample modules)
 *    live-flag     the `LIVE` switch, `VITE_SUTRA_LIVE`, or `liveOrMock` (mock-vs-live is not a choice any more)
 *    mock-name     an identifier shaped like `mockFoo`, `mock_x` or `MOCK_X`
 *  Comments count: a comment that still talks about the switch is stale. The build repeats the check on the output (scripts/check-bundle.mjs
 *  looks for strings taken from the deleted mocks in `dist/`). There is no KNOWN list: it starts empty and stays empty.
 *  The scanner tests below seed an offender of every rule, so a loosened regex goes red here. */

type RuleId = 'test-import' | 'live-flag' | 'mock-name'

const RULES: { id: RuleId; test: RegExp; fix: string }[] = [
  {
    id: 'test-import',
    test: /\b(?:from|import|require)\s*\(?\s*['"](?:[^'"]*\/)?(?:test|data)(?:\/[^'"]*)?['"]/,
    fix: 'production code never imports from a test/ or data/ folder; read the network and show an empty or error state',
  },
  { id: 'live-flag', test: /\bLIVE\b|VITE_SUTRA_LIVE|liveOrMock/, fix: 'there is no live switch: the network is the only runtime path' },
  { id: 'mock-name', test: /\bmock[A-Z_]|MOCK_/, fix: 'a mock has no place in production source; fixtures belong under src/test/' },
]

/** file -> the rules it breaks. */
export function scan(files: Record<string, string>): Map<string, Set<RuleId>> {
  const found = new Map<string, Set<RuleId>>()
  for (const [file, code] of Object.entries(files)) {
    for (const rule of RULES) {
      if (rule.test.test(code)) {
        if (!found.has(file)) found.set(file, new Set())
        found.get(file)!.add(rule.id)
      }
    }
  }
  return found
}

// Production source = every .ts/.tsx under src/ except tests, the e2e gate and test helpers (the same cut as ui-stack-rules.test.ts).
const raw = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const production: Record<string, string> = {}
for (const [key, code] of Object.entries(raw)) {
  if (key.startsWith('../') && !/\/(__tests__|e2e|test)\//.test(key)) production[key.slice(3)] = code
}

describe('the no-sample-data gate: production source reads the network only', () => {
  it('reads the real source (a gate that scans nothing proves nothing)', () => {
    expect(Object.keys(production).length).toBeGreaterThan(100)
    expect(production['App.tsx']).toContain('Routes')
    expect(production['api/config.ts']).toContain('EVENT_TYPES')
  })

  it('has no sample-data offence in any production file', () => {
    const offences: string[] = []
    for (const [file, rules] of scan(production)) {
      for (const id of rules) offences.push(`${file}: ${id} — ${RULES.find((r) => r.id === id)!.fix}`)
    }
    expect(offences).toEqual([])
  })

  it('has no src/data folder: the old sample modules are gone', () => {
    expect(Object.keys(production).filter((f) => f.startsWith('data/'))).toEqual([])
  })
})

describe('the scanner itself (so the gate cannot go quietly blind)', () => {
  const hit = (code: string): RuleId[] => [...(scan({ 'x.tsx': code }).get('x.tsx') ?? [])].sort()

  it('catches an import through test/ or data/, in every import form', () => {
    expect(hit("import x from '../data/mock'")).toEqual(['test-import'])
    expect(hit("import { y } from '../../data/source'")).toEqual(['test-import'])
    expect(hit("import { z } from '../test/liveHarness'")).toEqual(['test-import'])
    expect(hit("import type { T } from './test/fixtures/a'")).toEqual(['test-import'])
    expect(hit("const m = await import('../data/rows')")).toEqual(['test-import'])
    expect(hit("export { a } from '../data'")).toEqual(['test-import'])
  })

  it('leaves a path that only contains the words alone', () => {
    expect(hit("import { api } from '../api/client'")).toEqual([])
    expect(hit("import { x } from '../lib/metadata'")).toEqual([])
    expect(hit("import { x } from '../lib/testing'")).toEqual([])
    expect(hit("const label = 'test data'")).toEqual([])
    expect(hit("fetch('/api/data/rows')")).toEqual([])
  })

  it('catches the live switch in code and in a comment', () => {
    expect(hit("import { LIVE } from '../api/config'")).toEqual(['live-flag'])
    expect(hit('if (!LIVE) return')).toEqual(['live-flag'])
    expect(hit('// forced on with VITE_SUTRA_LIVE=1')).toEqual(['live-flag'])
    expect(hit('const r = liveOrMock(fn, sample)')).toEqual(['live-flag'])
  })

  it('does not mistake other upper-case names for the switch', () => {
    expect(hit('const FRAME_TYPES = []')).toEqual([])
    expect(hit('const DELIVERED = 1')).toEqual([])
    expect(hit("type S = 'live' | 'polling'")).toEqual([])
  })

  it('catches a mock identifier, and leaves a word that merely contains one', () => {
    expect(hit('export const mockProjects = []')).toEqual(['mock-name'])
    expect(hit('const mock_rows = []')).toEqual(['mock-name'])
    expect(hit('const MOCK_FILE_TEXT = ""')).toEqual(['mock-name'])
    expect(hit('const mocking = 1')).toEqual([])
  })

  it('reports every rule a file breaks', () => {
    expect(hit("import { mockUsage } from '../data/mock'\nif (!LIVE) {}")).toEqual(['live-flag', 'mock-name', 'test-import'])
  })
})
