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
 *    three-place    `three` or `@react-three/*` imported by a file that is no `three/**\/<Name>Canvas.tsx`
 *    canvas-static  a `<Name>Canvas` that is imported with the page: it is 800 kB, and is loaded when a picture is opened
 *    canvas-bare    a `<Name>Canvas` that is loaded without `lazy`, or in a file without <WebGLBoundary> (the list, where there is no WebGL)
 *    screen-below   an import from `screens/` in components/, hooks/, lib/ or api/: a page is made of these, they know no page
 *    own-money      dollars written by hand, and
 *    own-date       a date in the language of the browser: lib/money.ts and lib/when.ts have the words for both
 *  and on any .html/.js/.jsx/.mjs file under src/ (the UI is TypeScript only).
 *
 *  Break the scanner (loosen a regex) and the scanner tests below go red, so the gate itself is proven. */

type RuleId = 'dom-string' | 'legacy-route' | 'leave-the-app' | 'plain-anchor' | 'srcdoc' | 'html-string' | 'md-frame' | 'three-place' | 'canvas-static' | 'canvas-bare' | 'screen-below' | 'own-money' | 'own-date'

const RULES: { id: RuleId; test: { test: (code: string, file: string) => boolean }; fix: string }[] = [
  { id: 'dom-string', test: /\b(innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML)\b|\bdocument\.write\(/, fix: 'render it as JSX; markdown goes through components/chat/markdown.tsx' },
  { id: 'legacy-route', test: /['"`]\/(d\/|console\b)/, fix: "route inside the app (HashRouter, e.g. '/team/<id>'); the old server pages are frozen legacy" },
  { id: 'leave-the-app', test: /\blocation\.(assign|replace)\(|\blocation\.href\s*=|\bwindow\.open\(/, fix: 'navigate with React Router (useNavigate / <Link>)' },
  { id: 'plain-anchor', test: /<a\s[^>]*href=\{?["'`]\/(?!\/)/, fix: 'use <Link to="/..."> from react-router-dom' },
  { id: 'srcdoc', test: /\bsrcdoc\b/i, fix: 'a frame has `src` of a page a team built; a document is a React component (components/ui/FileBody.tsx)' },
  { id: 'html-string', test: /<![dD][oO][cC][tT][yY][pP][eE]|<html[\s>]|<body[\s>]/, fix: 'never build a page as a string; render JSX (markdown through components/chat/markdown.tsx)' },
  { id: 'md-frame', test: /\bFRAME\b[^=\n]*=\s*new Set\(\s*\[[^\]]*?['"`](?:md|markdown)['"`]/, fix: 'a .md file is shown by markdown.tsx in React, never in a frame (lib/files.ts fileKind)' },
  {
    id: 'three-place',
    test: { test: (code, file) => /(?:from|import)\s*\(?\s*['"](?:three|@react-three)(?:\/[^'"]*)?['"]/.test(code) && !/^three\/.*Canvas\.tsx$/.test(file) },
    fix: 'what is painted with Three.js is a <Name>Canvas.tsx under src/three/',
  },
  { id: 'canvas-static', test: /\b(?:import|export)\b[^;'"()]*['"][^'"]*\/\w*Canvas['"]/, fix: "load it with lazy(() => import('...Canvas'))" },
  {
    id: 'canvas-bare',
    test: {
      test: (code) => {
        const loads = code.match(/\bimport\(\s*['"][^'"]*\/\w*Canvas['"]\s*\)/g)?.length ?? 0
        const lazy = code.match(/\blazy\(\(\) => import\(\s*['"][^'"]*\/\w*Canvas['"]\s*\)\)/g)?.length ?? 0
        return loads > lazy || (loads > 0 && !code.includes('<WebGLBoundary'))
      },
    },
    fix: 'load it with lazy(), inside of <WebGLBoundary fallback={the list}>',
  },
  {
    id: 'screen-below',
    test: { test: (code, file) => /^(components|hooks|lib|api)\//.test(file) && /(?:from|import)\s*\(?\s*['"][^'"]*\/screens\//.test(code) },
    fix: 'what a page shares moves down: words into lib/, a hook into hooks/, a part into components/',
  },
  { id: 'own-money', test: { test: (code, file) => file !== 'lib/money.ts' && /\$\$\{[^}]*toFixed/.test(code) }, fix: 'money, moneyCell and moneyLimit of lib/money.ts' },
  { id: 'own-date', test: /\.toLocale(Date|Time)String\(/, fix: 'clock, day, when and the others of lib/when.ts' },
]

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
      if (rule.test.test(body, file)) {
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

  it('has no offence', () => {
    const found = [...scan(production)].flatMap(([file, ids]) => [...ids].map((id) => `${file}: ${id} — ${RULES.find((r) => r.id === id)!.fix}`))
    expect(found, 'native HTML, a way to the old UI, or a picture outside of the rule; see sutra-pro/AGENTS.md').toEqual([])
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

describe('the scanner sees a picture that breaks the rule of Three.js', () => {
  const hit = (file: string, code: string): RuleId[] => [...(scan({ [file]: code }).get(file) ?? [])].sort()
  const lazily = "const Canvas = lazy(() => import('../nest/NestCanvas'))\n"

  it('three-place: catches the packages in a page and beside a canvas, leaves the canvas and other names alone', () => {
    expect(hit('screens/X.tsx', "import { Canvas } from '@react-three/fiber'")).toEqual(['three-place'])
    expect(hit('three/nest/stage.ts', "import { Color } from 'three'")).toEqual(['three-place'])
    expect(hit('screens/X.tsx', "const t = await import('three/examples/x')")).toEqual(['three-place'])
    expect(hit('three/nest/NestCanvas.tsx', "import { Color } from 'three'")).toEqual([])
    expect(hit('screens/X.tsx', "import { NestScene } from '../three/nest/NestScene'")).toEqual([])
  })

  it('canvas-static: catches a canvas that comes with the page', () => {
    expect(hit('screens/X.tsx', "import NestCanvas from '../three/nest/NestCanvas'")).toEqual(['canvas-static'])
    expect(hit('three/index.ts', "export { default } from './nest/NestCanvas'")).toEqual(['canvas-static'])
  })

  it('canvas-bare: catches a canvas without lazy or without the list, leaves a whole one alone', () => {
    expect(hit('three/X.tsx', lazily)).toEqual(['canvas-bare'])
    expect(hit('three/X.tsx', "void import('./nest/NestCanvas')\n<WebGLBoundary fallback={list}>")).toEqual(['canvas-bare'])
    expect(hit('three/X.tsx', `${lazily}<WebGLBoundary fallback={list}>`)).toEqual([])
  })
})

describe('the scanner sees what belongs in a shared place', () => {
  const hit = (file: string, code: string): RuleId[] => [...(scan({ [file]: code }).get(file) ?? [])].sort()

  it('screen-below: catches a page in the four folders under it, leaves a page alone', () => {
    const line = "import { word } from '../../screens/org/words'"
    for (const folder of ['components/ui', 'hooks', 'lib', 'api']) expect(hit(`${folder}/x.ts`, line), folder).toEqual(['screen-below'])
    expect(hit('lib/x.ts', "const X = lazy(() => import('../screens/X'))")).toEqual(['screen-below'])
    expect(hit('screens/work/x.ts', line)).toEqual([])
  })

  it('own-money and own-date: catch what is written by hand, and leave the shared words alone', () => {
    expect(hit('screens/x.ts', 'const a = `$${usd.toFixed(2)}`')).toEqual(['own-money'])
    expect(hit('lib/money.ts', 'const a = `$${usd.toFixed(2)}`')).toEqual([])
    expect(hit('screens/x.ts', 'const a = new Date(at).toLocaleDateString()')).toEqual(['own-date'])
    expect(hit('screens/x.ts', "const a = n.toLocaleString('en-US')")).toEqual([])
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
  it('no document extension maps to the frame viewer: every page of the app asks lib/files.ts, and reads them in React', async () => {
    const { fileKind } = await import('../lib/files')
    for (const ext of ['md', 'markdown', 'csv', 'tsv', 'json', 'txt', 'log', 'py', 'yaml']) expect(fileKind(`a/b.${ext}`), `.${ext}`).not.toBe('frame')
    expect(fileKind('a.md')).toBe('markdown')
    // the frame is for a page a team built
    expect(fileKind('site/index.html')).toBe('frame')
  })
})
