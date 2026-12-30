import docBar from '../styles/doc-bar.css?raw'
import projectWork from '../screens/project/project-work.css?raw'

/** What the extended layout audit found (FIX2-AUDIT) and the declarations that fix each, pinned by value. jsdom does no layout, so the proof that the pixels are
 *  right is `npm run test:layout` (the pages these came from are named on each test); this file keeps a later edit from undoing the fix unseen. */

const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

/** The declarations of every rule (outside a media query) whose selector list is exactly `selector`, joined. */
function rule(css: string, selector: string): string {
  const out: string[] = []
  for (const m of squash(css).matchAll(/(?<=^|\})\s*([^{}@]+)\{([^{}]*)\}/g)) if (m[1]!.trim() === selector) out.push(m[2]!.trim())
  if (out.length === 0) throw new Error(`no rule "${selector}"`)
  return out.join(' ')
}

const px = (decls: string, prop: string): number => {
  const m = new RegExp(`(?:^|[; ])${prop}: (\\d+(?:\\.\\d+)?)px`).exec(decls)
  if (!m) throw new Error(`no ${prop} in ${decls}`)
  return Number(m[1])
}

describe('the project page: [/project/prj_0a1b2c3d4e5f] the title keeps a floor', () => {
  it('the header title block wraps the controls to a second row before it is squeezed below 14rem', () => {
    const d = rule(projectWork, '.ph-row .ph-left')
    expect(d).toContain('min-width: min(14rem, 100%);')
    expect(d).toContain('flex: 1 1 14rem;')
  })
})

describe('no text under 11px (rule R15) on the screens the audit opened', () => {
  it('a document kind badge is 11px', () => {
    expect(px(rule(docBar, '.doc-badge'), 'font-size')).toBe(11)
  })
})

describe('the bar over an opened document: one control height (rule R8)', () => {
  it('the back button, the Download button and the version label are all --control-h-sm', () => {
    const c = rule(docBar, '.doc-bar > .team-link, .doc-bar > .btn.ghost')
    expect(c).toContain('height: var(--control-h-sm);')
    expect(c).toContain('align-items: center;')
    expect(rule(docBar, '.doc-ver')).toContain('height: var(--control-h-sm);')
  })
})
