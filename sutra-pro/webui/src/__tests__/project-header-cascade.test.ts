import { describe, expect, it } from 'vitest'
import work from '../screens/project/project-work.css?raw'
import project from '../styles/project.css?raw'

/** F20b. A screen's sheet (project-work.css, imported by ProjectScreen) is emitted BEFORE the global sheets (project.css, imported by
 *  main.tsx), so a screen rule that ties a global rule on specificity LOSES it. `.proj-head-rich` tied `.proj-head` and lost: the header
 *  was centred (align-items:center, not stretch) and 16px apart (not 8px), so "Pause / Stop everything" and "Your request" floated in the
 *  middle of the pane and the header ran past the viewport (found with the layout audit: LAYOUT_ROUTES=/project/prj_0a1b2c3d4e5f).
 *  The narrow check: for every property the header's screen rule sets that the global `.proj-head` also sets, the screen selector must
 *  be MORE specific, so the result never depends on sheet order. */
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule {
  selector: string
  props: string[]
}
function rules(css: string): Rule[] {
  const out: Rule[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  for (let m = re.exec(strip(css)); m; m = re.exec(strip(css))) {
    const props = m[2]
      .split(';')
      .map((d) => d.split(':')[0].trim())
      .filter(Boolean)
    for (const selector of m[1].split(',').map((s) => s.trim())) out.push({ selector, props })
  }
  return out
}
/** How many classes a plain compound selector names (all this check needs: both sides are class-only selectors). */
const specificity = (selector: string): number => (selector.match(/\.[A-Za-z_][\w-]*/g) ?? []).length

describe('the project header: the screen sheet does not lose a tie to the global sheet', () => {
  const screenRules = rules(work).filter((r) => /(^|\.)proj-head-rich$/.test(r.selector) && !r.selector.includes(' '))
  const globalRules = rules(project).filter((r) => r.selector === '.proj-head')

  it('finds the rules it compares (the header\'s flow properties are set in both sheets)', () => {
    expect(screenRules.map((r) => r.selector)).toEqual(['.proj-head.proj-head-rich'])
    expect(globalRules).toHaveLength(1)
    const shared = screenRules.flatMap((r) => r.props).filter((p) => globalRules[0].props.includes(p))
    expect(shared.sort()).toEqual(['align-items', 'gap'])
  })

  it.each(['align-items', 'gap'])('%s: the screen selector is more specific than .proj-head', (prop) => {
    const screenSel = screenRules.find((r) => r.props.includes(prop))!.selector
    const globalSel = globalRules.find((r) => r.props.includes(prop))!.selector
    expect(specificity(screenSel)).toBeGreaterThan(specificity(globalSel))
  })
})

/** The header's status block (`.ph-mid`: the status word, the parts bar, the spend, Live) is deck screen 00's header. A rule from the first build set it to `display: none` below
 *  1180px, so a window of 1024px or 768px had no status, no parts count and no money spent in the header. It now wraps inside its own row. jsdom has no layout: the contract is read
 *  from the stylesheet, and the layout audit measures it in the built app (config.mjs assertions for the project route). */
describe('the project header keeps its status block at every width', () => {
  const css = strip(project)
  const decl = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^{}]*)\\}`).exec(css)
    if (!m) throw new Error(`no rule for ${selector}`)
    return m[1].replace(/\s+/g, ' ').trim()
  }

  it('.ph-mid is a flex row that wraps and may shrink, so a narrow window gives it a row instead of cutting it', () => {
    const mid = decl('.ph-mid')
    expect(mid).toContain('display: flex')
    expect(mid).toContain('flex-wrap: wrap')
    expect(mid).toContain('min-width: 0')
  })

  it('no media query hides .ph-mid (a width is never a reason to drop the status, the parts or the spend)', () => {
    const inMedia = [...css.matchAll(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)].map((m) => m[1])
    expect(inMedia.length).toBeGreaterThan(0)
    expect(inMedia.filter((body) => /\.ph-mid\b/.test(body))).toEqual([])
    expect(css).not.toMatch(/\.ph-mid\s*\{[^}]*display:\s*none/)
  })
})
