/** Every class and every custom property that the styles define has a user in the app. There is no list of names here: the test reads the stylesheets, and looks for
 *  each name in the strings of the production code. A name that is put together (`clamp-${n}`, `var(--face-${kind})`) is found by its beginning, which ends in a dash.
 *  What it cannot see: a class without a user whose name is also a word the code uses for something else ('tab', 'path'). */
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

interface Names { whole: Set<string>; begins: Set<string> }

/** The words that stand in the strings of one source file. A comparison, an import, a type and an attribute that is no class are no users. */
function readNames(file: string, code: string, into: Names): void {
  const take = (text: string, goesOn: boolean): void => {
    const words = text.split(/[\s.#>,:()]+/)
    words.forEach((w, i) => (goesOn && i === words.length - 1 && w.endsWith('-') ? into.begins : into.whole).add(w))
  }
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isLiteralTypeNode(n)) return
    if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer) && !/class/i.test(n.name.getText())) return
    if (ts.isBinaryExpression(n) && /^[!=]==$/.test(n.operatorToken.getText())) return [n.left, n.right].filter((side) => !ts.isStringLiteral(side)).forEach(visit)
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) take(n.text, false)
    if (ts.isTemplateExpression(n)) [n.head, ...n.templateSpans.map((s) => s.literal)].forEach((part, i) => take(part.text, i < n.templateSpans.length))
    ts.forEachChild(n, visit)
  }
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX))
}

const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')
const classesOf = (css: string): string[] => [...bare(css).matchAll(/([^{}]+)\{/g)].flatMap((rule) => [...rule[1].matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1]))
const propertiesOf = (css: string): string[] => [...bare(css).matchAll(/[{;\s](--[\w-]+)\s*:/g)].map((m) => m[1])

/** The names that the sheets define and nobody uses, as "file: name". */
function unused(sheets: Record<string, string>, code: Record<string, string>): string[] {
  const names: Names = { whole: new Set(), begins: new Set() }
  for (const [file, text] of Object.entries(code)) readNames(file, text, names)
  for (const css of Object.values(sheets)) for (const m of bare(css).matchAll(/var\(\s*(--[\w-]+)/g)) names.whole.add(m[1])
  const used = (name: string): boolean => names.whole.has(name) || [...names.begins].some((b) => b.length > 2 && name.startsWith(b))
  return Object.entries(sheets).flatMap(([file, css]) => [
    ...[...new Set(classesOf(css))].filter((c) => !used(c)).map((c) => `${file}: .${c}`),
    ...[...new Set(propertiesOf(css))].filter((p) => !used(p)).map((p) => `${file}: ${p}`),
  ])
}

/** The classes that two sheets style by themselves, as ".name: one.css, two.css". The sheets come with their pages and stay: a second owner changes the page of the
 *  first one as soon as both were open. A sheet may style the class of another one inside of its own (`.rv-card .btn`). */
function twoOwners(sheets: Record<string, string>): string[] {
  const owners = new Map<string, Set<string>>()
  for (const [file, css] of Object.entries(sheets)) {
    for (const rule of bare(css).matchAll(/([^{}]+)\{/g)) {
      for (const one of rule[1].split(/,(?![^(]*\))/)) {
        const name = /^\s*(\.-?[a-zA-Z_][\w-]*)\s*$/.exec(one)?.[1]
        if (name) owners.set(name, (owners.get(name) ?? new Set()).add(file))
      }
    }
  }
  return [...owners].filter(([, files]) => files.size > 1).map(([name, files]) => `${name}: ${[...files].join(', ')}`)
}

const sheets = import.meta.glob('../**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const source = import.meta.glob(['../**/*.{ts,tsx}', '!../__tests__/**', '!../test/**', '!../e2e/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('the styles hold nothing without a user', () => {
  it('reads the real styles and the real code', () => {
    expect(Object.values(sheets).flatMap(classesOf).length).toBeGreaterThan(800)
    expect(Object.keys(source).length).toBeGreaterThan(300)
  })

  it('has no class and no custom property that no code uses (delete the rule, or use it)', () => {
    expect(unused(sheets, source)).toEqual([])
  })

  it('has no class with two owners: a page looks the same, whatever was open before it (give one of them another name)', () => {
    expect(twoOwners(sheets)).toEqual([])
  })
})

describe('the scanner', () => {
  const css = ':root { --a: 1px; --face-x: red; }\n.one { top: var(--a) }\n.clamp-2, .two:hover .three { left: 0 }'
  it('finds what nobody uses', () => {
    expect(unused({ s: css }, { 'x.tsx': "const a = <p className=\"one\">two</p>; if (b === 'three') c()" })).toEqual(['s: .clamp-2', 's: .two', 's: .three', 's: --face-x'])
  })
  it('finds a class that two sheets style, not one that a sheet styles inside of its own', () => {
    const two = '@media (max-width: 9px) { .a, .rr-acts { top: 0 } }\n.b:is(.x, .y, .z) .btn { top: 0 }'
    expect(twoOwners({ 'one.css': '.rr-acts { left: 0 } .y { left: 0 } .btn { left: 0 }', 'two.css': two })).toEqual(['.rr-acts: one.css, two.css'])
  })
  it('knows a name in a condition, in a selector and one that is put together', () => {
    const code = "<p className={`one clamp-${n}${on ? ' two' : ''}`} style={{ color: `var(--face-${k})` }} />; el.querySelector('.three > b')"
    expect(unused({ s: css }, { 'x.tsx': code })).toEqual([])
  })
})
