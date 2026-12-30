/** NO-DEFAULT-OPEN GATE (D536) — the owner: "everywhere dropdowns should be collapsed by default".
 *
 *  Nothing in production source may start open. This test reads every production file and fails on:
 *    details-open    a `<details open>` (the bare attribute; `open={expr}` is a value the caller computes, e.g. a search hit)
 *    default-open    a `defaultOpen` prop or variable (the Disclosure primitive has none)
 *    state-open      `const [open, ...] = useState(<truthy>)` where the name says open / expanded / shown / visible; <truthy> is
 *                    `true`, `!0`, `!!1`, `Boolean(1)`, `Boolean(true)` or a lazy initializer returning one (`() => true`,
 *                    `(): boolean => !0`, `() => { return true }`), with or without a type argument or a `React.` prefix
 *  A disclosure that must open does it with `reveal` (components/ui/Disclosure.tsx), which only ever opens it.
 *
 *  There is no exception. The scanner itself is proven below by seeded offenders. */

type RuleId = 'details-open' | 'default-open' | 'state-open'

const RULES: { id: RuleId; fix: string; find: (code: string) => string[] }[] = [
  {
    id: 'details-open',
    fix: 'a <details> starts closed; open it from a value the caller computes (`open={matches}`)',
    find: (code) => (/<details\b[^>]*\sopen(?![\w=-])/.test(code) ? ['<details open>'] : []),
  },
  {
    id: 'default-open',
    fix: 'there is no defaultOpen; start closed and pass `reveal`',
    find: (code) => (/\bdefaultOpen\b/.test(code) ? ['defaultOpen'] : []),
  },
  {
    id: 'state-open',
    fix: 'state that says open/expanded/shown/visible starts false; open it with `reveal` or the person\'s click',
    find: (code) => {
      const names: string[] = []
      const truthy = String.raw`(?:true|!0|!!1|Boolean\(\s*(?:true|1)\s*\))`
      const lazy = String.raw`\(\s*\)\s*(?::\s*[\w<>]+\s*)?=>\s*(?:\(?\s*${truthy}\s*\)?|\{\s*return\s+${truthy}\s*;?\s*\})`
      const re = new RegExp(
        String.raw`\bconst\s*\[\s*(\w+)\s*(?:,[^\]]*)?\]\s*=\s*(?:React\.)?useState\s*(?:<[^>]*>)?\(\s*(?:${truthy}|${lazy})\s*\)`,
        'g',
      )
      for (const m of code.matchAll(re)) if (/open|expanded|shown|visible/i.test(m[1])) names.push(m[1])
      return names
    },
  },
]

/** Code with comments blanked (a comment may quote `defaultOpen` to explain that it does not exist). */
function stripComments(code: string): string {
  return code
    .split('\n')
    .map((line) => {
      const t = line.trim()
      if (t.startsWith('*') || t.startsWith('/*') || t.startsWith('//')) return ''
      return line.replace(/(^|[^:'"`])\/\/.*$/, '$1')
    })
    .join('\n')
}

/** `file: rule (what)` for every offence. */
export function offences(files: Record<string, string>): string[] {
  const out: string[] = []
  for (const [file, code] of Object.entries(files)) {
    const body = stripComments(code)
    for (const rule of RULES) {
      for (const what of rule.find(body)) out.push(`${file}: ${rule.id} (${what}) — ${rule.fix}`)
    }
  }
  return out
}

// Production source = every .ts/.tsx under src/ except tests, the e2e gate and test helpers (same rule as ui-stack-rules).
const raw = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const production: Record<string, string> = {}
for (const [key, code] of Object.entries(raw)) {
  if (key.startsWith('../') && !/\/(__tests__|e2e|test)\//.test(key)) production[key.slice(3)] = code
}

describe('no default-open: nothing in the app starts open', () => {
  it('reads the real source (a gate that scans nothing proves nothing)', () => {
    expect(Object.keys(production).length).toBeGreaterThan(100)
    expect(production['screens/ProjectScreen.tsx']).toContain('MapView')
    expect(production['components/ui/Disclosure.tsx']).toContain('Disclosure')
  })

  it('the real tree has no offender', () => {
    expect(offences(production), 'a disclosure starts open; see components/ui/Disclosure.tsx').toEqual([])
  })
})

describe('the scanner itself (so the gate cannot go quietly blind)', () => {
  const seed = (code: string, file = 'screens/Seeded.tsx'): string[] => offences({ [file]: code })

  it('fails a seeded useState(true) named open / expanded / shown / visible, in every spelling', () => {
    expect(seed('const [open, setOpen] = useState(true)')).toHaveLength(1)
    expect(seed('const [expanded, setExpanded] = useState<boolean>(true)')).toHaveLength(1)
    expect(seed('const [isShown, setShown] = useState(!0)')).toHaveLength(1)
    expect(seed('const [panelVisible, set] = useState( true )')).toHaveLength(1)
    expect(seed('const [Opened, set] = useState(true)')).toHaveLength(1)
    expect(seed('const [seededOpen] = useState(true)')).toHaveLength(1)
  })

  it('fails a seeded lazy initializer, in every spelling (useState(() => true) started the scope menu open and nothing noticed)', () => {
    expect(seed('const [scopeOpen, setScopeOpen] = useState(() => true)')).toHaveLength(1)
    expect(seed('const [open, setOpen] = useState(() => !0)')).toHaveLength(1)
    expect(seed('const [open, setOpen] = useState((): boolean => true)')).toHaveLength(1)
    expect(seed('const [open, setOpen] = useState<boolean>(() => true)')).toHaveLength(1)
    expect(seed('const [open, setOpen] = useState(() => { return true })')).toHaveLength(1)
    expect(seed('const [open, setOpen] = useState( () => ( true ) )')).toHaveLength(1)
  })

  it('fails a seeded typed, coerced or namespaced initial value', () => {
    expect(seed('const [open, setOpen] = useState<boolean>(true)')).toHaveLength(1)
    expect(seed('const [open, setOpen] = useState(Boolean(1))')).toHaveLength(1)
    expect(seed('const [open, setOpen] = useState(Boolean(true))')).toHaveLength(1)
    expect(seed('const [open, setOpen] = useState(!!1)')).toHaveLength(1)
    expect(seed('const [open, setOpen] = React.useState(true)')).toHaveLength(1)
  })

  it('fails a seeded defaultOpen, as a prop, a key, a default value or a read', () => {
    expect(seed('<Section defaultOpen />')).toHaveLength(1)
    expect(seed('<Section defaultOpen={true} />')).toHaveLength(1)
    expect(seed('const cfg = { defaultOpen: true }')).toHaveLength(1)
    expect(seed('const [open] = useState(props.defaultOpen)')).toHaveLength(1)
  })

  it('leaves alone lazy and coerced initializers that start closed', () => {
    expect(seed('const [open, setOpen] = useState(() => false)')).toEqual([])
    expect(seed('const [open, setOpen] = useState(() => { return false })')).toEqual([])
    expect(seed('const [open, setOpen] = useState(Boolean(0))')).toEqual([])
    expect(seed('const [open, setOpen] = useState(!!0)')).toEqual([])
    expect(seed('const [busy, setBusy] = useState(() => true)')).toEqual([])
    expect(seed('const [open, setOpen] = useState(() => hits > 0)')).toEqual([])
  })

  it('leaves alone state that starts false, or whose name is not about opening', () => {
    expect(seed('const [open, setOpen] = useState(false)')).toEqual([])
    expect(seed('const [busy, setBusy] = useState(true)')).toEqual([])
    expect(seed('const [open, setOpen] = useState(reveal)')).toEqual([])
  })

  it('fails a seeded <details open> and a defaultOpen, and leaves a computed open={…} alone', () => {
    expect(seed('<details open><summary>x</summary></details>')).toHaveLength(1)
    expect(seed('<details className="a"\n  open\n>x</details>')).toHaveLength(1)
    expect(seed('<Thing defaultOpen />')).toHaveLength(1)
    expect(seed('<details className="rc" open={hits > 0}>x</details>')).toEqual([])
    expect(seed('<details className="a" data-open="x">x</details>')).toEqual([])
  })

  it('ignores a comment that merely names the banned thing', () => {
    expect(seed(' *  there is no defaultOpen')).toEqual([])
    expect(seed('// const [open] = useState(true)')).toEqual([])
  })
})
