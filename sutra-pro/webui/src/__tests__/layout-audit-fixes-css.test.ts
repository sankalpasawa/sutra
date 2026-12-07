import livechat from '../styles/livechat.css?raw'
import teamChat from '../styles/team-chat.css?raw'
import library from '../styles/library.css?raw'
import vault from '../styles/vault.css?raw'
import docBar from '../styles/doc-bar.css?raw'
import sidebarSections from '../styles/sidebar-sections.css?raw'
import projectWork from '../screens/project/project-work.css?raw'
import newProject from '../styles/new-project.css?raw'

/** What the extended layout audit found (FIX2-AUDIT) and the declarations that fix each, pinned by value. jsdom does no layout, so the proof that the pixels are
 *  right is `npm run test:layout` (the pages these came from are named on each test); this file keeps a later edit from undoing the fix unseen, and for the one
 *  defect no audit rule can see (the chat 340px tall in a panel 800px tall) it is the only guard. */

const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

/** The declarations of every rule (outside a media query) whose selector list is exactly `selector`, joined. */
function rule(css: string, selector: string): string {
  const out: string[] = []
  for (const m of squash(css).matchAll(/(?<=^|\})\s*([^{}@]+)\{([^{}]*)\}/g)) if (m[1]!.trim() === selector) out.push(m[2]!.trim())
  if (out.length === 0) throw new Error(`no rule "${selector}"`)
  return out.join(' ')
}

/** The body of `@media (<query>) { ... }` (one level of braces inside), or ''. */
function media(css: string, query: string): string {
  const flat = squash(css)
  const at = flat.indexOf(`@media (${query}) {`)
  if (at < 0) return ''
  let depth = 0
  for (let i = flat.indexOf('{', at); i < flat.length; i++) {
    if (flat[i] === '{') depth++
    if (flat[i] === '}' && --depth === 0) return flat.slice(flat.indexOf('{', at) + 1, i)
  }
  return ''
}

const px = (decls: string, prop: string): number => {
  const m = new RegExp(`(?:^|[; ])${prop}: (\\d+(?:\\.\\d+)?)px`).exec(decls)
  if (!m) throw new Error(`no ${prop} in ${decls}`)
  return Number(m[1])
}

describe('the team page: [/team/web-design [chat with Asha open]] a drawer below 1580px, and the chat fills it', () => {
  it('three columns need about 1580px: below it the panel is a drawer over the page and the rail and centre keep two columns', () => {
    const m = media(teamChat, 'max-width: 1580px')
    expect(m).toContain('.team-body.has-side { grid-template-columns: var(--chat-w) minmax(0, 1fr); }')
    expect(m).toMatch(/\.team-side \{[^}]*position: fixed;[^}]*top: 0;[^}]*right: 0;[^}]*bottom: 0;[^}]*width: min\(480px, 100vw\);/)
  })

  it('below 1100px the page is one column, and that rule comes after the 1580px one so it wins', () => {
    expect(media(teamChat, 'max-width: 1100px')).toContain('.team-body.has-side { grid-template-columns: minmax(0, 1fr); }')
    expect(squash(teamChat).indexOf('@media (max-width: 1100px)')).toBeGreaterThan(squash(teamChat).indexOf('@media (max-width: 1580px)'))
  })

  it('the shared chat fills Asha\'s panel instead of keeping its 340px COLUMN basis as a height', () => {
    const d = rule(teamChat, '.team-chat > .lc')
    expect(d).toContain('flex: 1 1 auto;')
    expect(d).toContain('width: auto;')
    expect(d).toContain('border-left: 0;')
  })
})

describe('the project page: [/project/prj_0a1b2c3d4e5f] the title keeps a floor', () => {
  it('the header title block wraps the controls to a second row before it is squeezed below 14rem', () => {
    const d = rule(projectWork, '.ph-row .ph-left')
    expect(d).toContain('min-width: min(14rem, 100%);')
    expect(d).toContain('flex: 1 1 14rem;')
  })
})

describe('no text under 11px (rule R15) on the screens the audit opened', () => {
  it('a skill rule tag, the Vault graph label and an agent badge, and a document kind badge, are 11px', () => {
    expect(px(rule(library, '.rule-tag'), 'font-size')).toBe(11)
    expect(px(rule(vault, '.vglabel'), 'font-size')).toBe(11)
    expect(px(rule(vault, '.vwho'), 'font-size')).toBe(11)
    expect(px(rule(docBar, '.doc-badge'), 'font-size')).toBe(11)
  })

  it('the "Project made" badge of the New project confirmation is 11px (found by the audit of the card after Create)', () => {
    expect(px(rule(newProject, '.npf-badge'), 'font-size')).toBe(11)
  })

  it('the agent badge is tall enough for 11px', () => {
    const d = rule(vault, '.vwho')
    expect(d).toContain('min-width: 20px;')
    expect(d).toContain('height: 18px;')
  })
})

describe('labels that never wrap (rule R4)', () => {
  it('a Vault tree label is one line with an ellipsis, and the Open graph button keeps its width', () => {
    const l = rule(vault, '.vlabel')
    expect(l).toContain('white-space: nowrap;')
    expect(l).toContain('text-overflow: ellipsis;')
    expect(l).toContain('overflow: hidden;')
    const g = rule(vault, '.gbtn')
    expect(g).toContain('white-space: nowrap;')
    expect(g).toContain('flex: none;')
  })

  it('a sidebar menu is as wide as its longest note, up to 320px, so "Moves it and its 1 project to Archived" is one line', () => {
    const d = rule(sidebarSections, '.sb-menu')
    expect(d).toContain('width: max-content;')
    expect(d).toContain('max-width: min(320px, calc(100vw - 32px));')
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

describe('the shared chat below 981px: [/ , /team/web-design, /project/prj_0a1b2c3d4e5f at 768]', () => {
  const m = media(livechat, 'max-width: 980px')
  it('is hidden as a docked column, and stays where it is the content of its place', () => {
    expect(m).toContain('.lc { display: none; }')
    expect(m).toContain('.lc-page .lc, .start-org > .lc, .team-chat > .lc { display: flex; }')
  })

  it("the project's chat is a drawer over the work, 340px wide at most", () => {
    expect(m).toContain('.proj-body { position: relative; }')
    expect(m).toMatch(/\.proj-body > \.lc \{[^}]*display: flex;[^}]*position: absolute;[^}]*top: 0;[^}]*right: 0;[^}]*bottom: 0;[^}]*width: min\(var\(--chat-w\), 100%\);/)
  })
})
