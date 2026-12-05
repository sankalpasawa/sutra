/** UI STACK GATE — the owner's standing rule (sutra-pro/AGENTS.md, "The UI is React + Three.js: never native HTML").
 *
 *  Sutra Pro's interface is React + TypeScript; Three.js draws the graph/spatial views; nothing is built as server-rendered
 *  or hand-written HTML, and nothing in the app hands the user to the old server-rendered pages. This test reads every
 *  production source file and fails the build on:
 *    dom-string     innerHTML / outerHTML / insertAdjacentHTML / dangerouslySetInnerHTML / document.write
 *    legacy-route   a string that points at a server page ('/d/<team>/', '/console')
 *    leave-the-app  location.assign/replace, location.href =, window.open(
 *    plain-anchor   an <a href="/..."> (a root-relative anchor leaves the single-page app; use <Link to="/..."> / navigate)
 *    srcdoc         an iframe `srcDoc` / `srcdoc` (a page written by hand and mounted in a frame; a frame carries `src` of a BUILT page only)
 *    html-string    a string that builds a page: `<!doctype`, `<html`, `<body` in a .ts/.tsx production file
 *    md-frame       a FRAME set (the viewers that put a file in a frame) that lists `md` / `markdown`: a document is React, never a frame
 *  and on any .html/.js/.jsx/.mjs file under src/ (the UI is TypeScript only).
 *
 *  KNOWN is the debt this gate was introduced with. It can only SHRINK: a new offence fails here, and an entry whose offence is
 *  gone fails too ("remove it"), so nobody has to remember to tidy it. Break the scanner (loosen a regex) and the scanner
 *  tests below go red, so the gate itself is proven. */

type RuleId = 'dom-string' | 'legacy-route' | 'leave-the-app' | 'plain-anchor' | 'srcdoc' | 'html-string' | 'md-frame'

const RULES: { id: RuleId; test: RegExp; fix: string }[] = [
  { id: 'dom-string', test: /\b(innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML)\b|\bdocument\.write\(/, fix: 'render it as JSX; markdown goes through components/chat/markdown.tsx' },
  { id: 'legacy-route', test: /['"`]\/(d\/|console\b)/, fix: "route inside the app (HashRouter, e.g. '/team/<id>'); the old server pages are frozen legacy" },
  { id: 'leave-the-app', test: /\blocation\.(assign|replace)\(|\blocation\.href\s*=|\bwindow\.open\(/, fix: 'navigate with React Router (useNavigate / <Link>)' },
  { id: 'plain-anchor', test: /<a\s[^>]*href=\{?["'`]\/(?!\/)/, fix: 'use <Link to="/..."> from react-router-dom' },
  { id: 'srcdoc', test: /\bsrcdoc\b/i, fix: 'a frame has `src` of a page a team built; a document is a React component (components/ui/FileBody.tsx)' },
  { id: 'html-string', test: /<![dD][oO][cC][tT][yY][pP][eE]|<html[\s>]|<body[\s>]/, fix: 'never build a page as a string; render JSX (markdown through components/chat/markdown.tsx)' },
  { id: 'md-frame', test: /\bFRAME\b[^=\n]*=\s*new Set\(\s*\[[^\]]*?['"`](?:md|markdown)['"`]/, fix: 'a .md file is shown by markdown.tsx in React, never in a frame (api/catalog.ts viewerFor, screens/team/result.ts fileKind)' },
]

/** Offences that existed when the gate was added, each owned by the work that removes it. */
const KNOWN: Record<string, RuleId[]> = {}

/** Code with comments blanked (a comment may quote a legacy route to explain it; that is not an offence). */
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

/** file -> the rules it breaks. */
export function scan(files: Record<string, string>): Map<string, Set<RuleId>> {
  const found = new Map<string, Set<RuleId>>()
  for (const [file, code] of Object.entries(files)) {
    const body = stripComments(code)
    for (const rule of RULES) {
      if (rule.test.test(body)) {
        if (!found.has(file)) found.set(file, new Set())
        found.get(file)!.add(rule.id)
      }
    }
  }
  return found
}

// Production source = every .ts/.tsx under src/ except tests, the e2e gate and test helpers. Files that sit beside this one
// (src/__tests__/) come back as './x', everything else as '../x': only '../' keys outside a test folder are production.
const raw = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const production: Record<string, string> = {}
for (const [key, code] of Object.entries(raw)) {
  if (key.startsWith('../') && !/\/(__tests__|e2e|test)\//.test(key)) production[key.slice(3)] = code
}
const markup = import.meta.glob('../**/*.{html,js,jsx,mjs}')

describe('the UI stack gate: React + TypeScript only, never native HTML', () => {
  it('reads the real source (a gate that scans nothing proves nothing)', () => {
    expect(Object.keys(production).length).toBeGreaterThan(100)
    expect(production['App.tsx']).toContain('Routes')
  })

  it('has no .html / .js / .jsx / .mjs file under src/', () => {
    expect(Object.keys(markup)).toEqual([])
  })

  it('has no NEW offence: every violation is on the KNOWN list', () => {
    const fresh: string[] = []
    for (const [file, rules] of scan(production)) {
      for (const id of rules) {
        if (!(KNOWN[file] ?? []).includes(id)) fresh.push(`${file}: ${id} — ${RULES.find((r) => r.id === id)!.fix}`)
      }
    }
    expect(fresh, 'new native-HTML / old-UI offence(s); build it in React (see sutra-pro/AGENTS.md)').toEqual([])
  })

  it('has no STALE entry: every KNOWN offence still exists (delete the entry once the offence is fixed)', () => {
    const found = scan(production)
    const stale: string[] = []
    for (const [file, ids] of Object.entries(KNOWN)) {
      for (const id of ids) if (!found.get(file)?.has(id)) stale.push(`${file}: ${id}`)
    }
    expect(stale).toEqual([])
  })
})

describe('the scanner itself (so the gate cannot go quietly blind)', () => {
  const hit = (code: string): RuleId[] => [...(scan({ 'x.tsx': code }).get('x.tsx') ?? [])].sort()

  it('catches DOM-string injection', () => {
    expect(hit('el.innerHTML = html')).toEqual(['dom-string'])
    expect(hit('<div dangerouslySetInnerHTML={{ __html: h }} />')).toEqual(['dom-string'])
    expect(hit('document.write(x)')).toEqual(['dom-string'])
  })

  it('catches a link to the old server pages, in every quote style', () => {
    expect(hit("const to = '/d/web/'")).toEqual(['legacy-route'])
    expect(hit('const to = `/d/${id}/?view=detail`')).toEqual(['legacy-route'])
    expect(hit('const to = "/console"')).toEqual(['legacy-route'])
  })

  it('catches leaving the single-page app', () => {
    expect(hit('window.location.assign(url)')).toEqual(['leave-the-app'])
    expect(hit('window.location.href = url')).toEqual(['leave-the-app'])
    expect(hit("window.open('https://example.com')")).toEqual(['leave-the-app'])
  })

  it('catches a root-relative plain anchor, and leaves an external one and a Link alone', () => {
    expect(hit('<a className="x" href="/work">Work</a>')).toEqual(['plain-anchor'])
    expect(hit('<a href="https://example.com">out</a>')).toEqual([])
    expect(hit('<Link to="/work">Work</Link>')).toEqual([])
  })

  it('ignores a comment that merely quotes a legacy route', () => {
    expect(hit(" *  server pages (`/d/<team>/`) are replaced")).toEqual([])
    expect(hit("// '/d/web/' was the old page")).toEqual([])
  })

  it('does not mistake a hash route or an API path for a legacy route', () => {
    expect(hit("navigate('/team/web')")).toEqual([])
    expect(hit("api.get('/api/departments')")).toEqual([])
  })
})

describe('the scanner sees a page written by hand and mounted in a frame', () => {
  const hit = (code: string): RuleId[] => [...(scan({ 'x.tsx': code }).get('x.tsx') ?? [])].sort()

  it('srcdoc: catches srcDoc= and srcdoc in every spelling, leaves src alone', () => {
    expect(hit('<iframe sandbox="" srcDoc={doc} />')).toEqual(['srcdoc'])
    expect(hit('<iframe srcdoc="<p>x</p>" />')).toEqual(['srcdoc'])
    expect(hit('el.setAttribute("srcdoc", x)')).toEqual(['srcdoc'])
    expect(hit('<iframe sandbox="" src={viewUrl(d, n, r)} />')).toEqual([])
  })

  it('html-string: catches a string that builds a page, in every quote style and case', () => {
    expect(hit("const d = '<!doctype html><p>x</p>'")).toEqual(['html-string'])
    expect(hit('const d = `<!DOCTYPE html>${body}`')).toEqual(['html-string'])
    expect(hit('const d = "<html><head></head>"')).toEqual(['html-string'])
    expect(hit("const d = '<body>' + x + '</body>'")).toEqual(['html-string'])
    expect(hit("const d = `<body style='margin:0'>${x}`")).toEqual(['html-string'])
  })

  it('html-string: leaves ordinary JSX, words that merely start the same, and a comment alone', () => {
    expect(hit('<div className="body">x</div>')).toEqual([])
    expect(hit('<Html center distanceFactor={11}>label</Html>')).toEqual([])
    expect(hit("const htmlKind = 'html'")).toEqual([])
    expect(hit('// builds <html> by hand once')).toEqual([])
    expect(hit(' *  a <body> string')).toEqual([])
  })

  it('md-frame: catches a FRAME set that lists md or markdown, even across lines; leaves a page-only set alone', () => {
    expect(hit("const FRAME = new Set(['html', 'htm', 'md', 'png'])")).toEqual(['md-frame'])
    expect(hit("const FRAME: ReadonlySet<string> = new Set(['markdown', 'html'])")).toEqual(['md-frame'])
    expect(hit("const FRAME = new Set([\n  'html',\n  'md',\n])")).toEqual(['md-frame'])
    expect(hit("const FRAME = new Set(['html', 'htm'])")).toEqual([])
    expect(hit("const FRAME = new Set(['html'])\nconst DOCS = new Set(['md'])")).toEqual([])
    expect(hit("const FRAME = new Set(['html'])\nif (FRAME.has(e)) return 'frame'\nif (e === 'md') return 'markdown'")).toEqual([])
  })
})

describe('a document is never shown in a frame', () => {
  it('no KNOWN entry excuses a srcdoc, a page string or a document in a frame: the allow-list for them is empty', () => {
    const excused = Object.entries(KNOWN).filter(([, ids]) => ids.some((id) => id === 'srcdoc' || id === 'html-string' || id === 'md-frame'))
    expect(excused).toEqual([])
  })

  it('the real tree has no srcdoc, no page string and no document in a frame', () => {
    const bad = [...scan(production)].filter(([, ids]) => ids.has('srcdoc') || ids.has('html-string') || ids.has('md-frame')).map(([f]) => f)
    expect(bad).toEqual([])
  })

  it('no document extension maps to the frame viewer: the Library catalog and the team page both read them in React', async () => {
    const { viewerFor } = await import('../api/catalog')
    const { fileKind } = await import('../screens/team/result')
    for (const ext of ['md', 'markdown', 'csv', 'tsv', 'json', 'txt', 'log', 'py', 'yaml']) {
      expect(viewerFor(`a/b.${ext}`), `catalog viewerFor .${ext}`).not.toBe('frame')
      expect(fileKind(`a/b.${ext}`), `team fileKind .${ext}`).not.toBe('frame')
    }
    expect(viewerFor('a.md')).toBe('markdown')
    expect(fileKind('a.md')).toBe('markdown')
    // the frame is for a page a team built
    expect(viewerFor('site/index.html')).toBe('frame')
    expect(fileKind('site/index.html')).toBe('frame')
  })
})
