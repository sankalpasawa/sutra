import tokens from '../styles/tokens.css?raw'
import layout from '../styles/layout.css?raw'
import base from '../styles/base.css?raw'
import a11y from '../styles/a11y.css?raw'
import shell from '../styles/shell.css?raw'
import vault from '../styles/vault.css?raw'
import livechat from '../styles/livechat.css?raw'
import team from '../styles/team.css?raw'
import main from '../main.tsx?raw'

/** The layout system is CSS, and jsdom does no layout: this proves the
 *  DECLARATIONS exist and are wired (tokens, primitives, import order), not
 *  pixels. Pixels are checked later by the layout audit. */

const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

/** The declarations of every rule whose selector list is exactly `selector`, joined. */
function rule(css: string, selector: string): string {
  const out: string[] = []
  for (const m of squash(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() === selector) out.push(m[2].trim())
  }
  if (out.length === 0) throw new Error(`no rule "${selector}"`)
  return out.join(' ')
}

const TOKENS: Record<string, string> = {
  '--space-1': '4px',
  '--space-2': '8px',
  '--space-3': '12px',
  '--space-4': '16px',
  '--space-5': '24px',
  '--space-6': '32px',
  '--control-h-sm': '30px',
  '--control-h': '36px',
  '--control-pad-x': '12px',
  '--badge-size': '16px',
  '--badge-ring': 'var(--bg)',
  '--sidebar-w': '264px',
  '--sidebar-w-collapsed': '68px',
  '--chat-w': '340px',
  '--ring': '2px solid var(--primary)',
  '--ring-offset': '2px',
  '--measure': '68ch',
}

describe('layout foundation: tokens.css', () => {
  const flat = squash(tokens)
  // Blocks whose selector is exactly `:root` (the unthemed ones).
  const rootBody = [...flat.matchAll(/(?:^|\}) ?:root \{([^{}]*)\}/g)].map((m) => m[1]).join(' ')
  // The two themed dark blocks.
  const darkBody = [
    ...flat.matchAll(/:root:not\(\[data-theme='light'\]\) \{([^{}]*)\}/g),
    ...flat.matchAll(/:root\[data-theme='dark'\] \{([^{}]*)\}/g),
  ]
    .map((m) => m[1])
    .join(' ')

  it('finds the blocks it checks (a scan of nothing proves nothing)', () => {
    expect(rootBody).toContain(' --bg:')
    expect(darkBody).toContain(' --bg:')
  })

  it.each(Object.entries(TOKENS))('defines %s: %s in :root', (name, value) => {
    expect(rootBody).toContain(` ${name}: ${value};`)
  })

  it('themes none of them (the dark blocks hold no layout token)', () => {
    for (const name of Object.keys(TOKENS)) expect(darkBody).not.toContain(` ${name}:`)
  })
})

describe('layout foundation: layout.css primitives', () => {
  it('.tb wraps, centres and may shrink; .tb-note takes its own row; .tb-end pushes right', () => {
    const tb = rule(layout, '.tb')
    expect(tb).toContain('display: flex')
    expect(tb).toContain('flex-wrap: wrap')
    expect(tb).toContain('align-items: center')
    expect(tb).toContain('gap: var(--space-2) var(--space-3)')
    expect(tb).toContain('min-width: 0')
    expect(rule(layout, '.tb > *')).toContain('min-width: 0')
    expect(rule(layout, '.tb-note')).toContain('flex: 1 0 100%')
    expect(rule(layout, '.tb-note')).toContain('order: 99')
    expect(rule(layout, '.tb-end')).toContain('margin-inline-start: auto')
  })

  it('.ctl has one height and never wraps its label', () => {
    const ctl = rule(layout, '.ctl')
    expect(ctl).toContain('height: var(--control-h)')
    expect(ctl).toContain('white-space: nowrap')
    expect(ctl).toContain('align-items: center')
    expect(rule(layout, '.ctl-sm')).toContain('height: var(--control-h-sm)')
    expect(rule(layout, '.ctl-icon')).toContain('width: var(--control-h)')
    expect(rule(layout, '.ctl .lbl')).toContain('text-overflow: ellipsis')
  })

  it('control height applies only under .tb (no global .btn rule)', () => {
    expect(rule(layout, '.tb .btn, .tb .bchippill, .tb .ctx-chip')).toContain('height: var(--control-h)')
    expect(squash(layout)).not.toMatch(/(^|\}) ?\.btn[ ,{]/)
  })

  it('icons do not shrink and rows centre; .ic-lines puts the icon on the first line (1lh)', () => {
    expect(rule(layout, '.icon')).toContain('flex: none')
    expect(rule(layout, '.icon')).toContain('vertical-align: -0.125em')
    expect(rule(layout, '.ic-lines')).toContain('grid-template-columns: auto minmax(0, 1fr)')
    expect(rule(layout, '.ic-lines > .icon')).toContain('1lh')
    expect(rule(layout, '.ic-lines > .icon')).toContain('var(--ic, 16px)')
  })

  it('the badge dot hangs off the glyph corner', () => {
    expect(rule(layout, '.badge-anchor')).toContain('position: relative')
    const dot = rule(layout, '.badge-dot')
    expect(dot).toContain('position: absolute')
    expect(dot).toContain('top: 0')
    expect(dot).toContain('right: 0')
    expect(dot).toContain('translate(60%, -60%)') // centre outside the glyph's corner: the rail audit (R7) fails a dot over the icon
    expect(dot).toContain('min-width: var(--badge-size)')
    expect(dot).toContain('0 0 0 2px var(--badge-ring)')
  })

  it('a card is a shrinkable flex column with a pinned footer', () => {
    expect(rule(layout, '.card')).toContain('display: flex')
    expect(rule(layout, '.card')).toContain('flex-direction: column')
    expect(rule(layout, '.card')).toContain('min-width: 0')
    expect(rule(layout, '.card > .card-foot')).toContain('margin-top: auto')
  })

  it('no layout token and no primitive is defined without a user (each deletion is a grep that finds nothing)', () => {
    const unused = ['--icon', '--rail-w', '--icon-xs', '--icon-sm', '--icon-md', '--icon-lg', '--clamp-lines', '--control-h-lg']
    for (const name of unused) expect(tokens).not.toContain(`${name}:`)
    for (const cls of ['.ic-row', '.cards', '.card-title', '.nowrap']) expect(squash(layout)).not.toContain(`${cls} `)
  })

  it('the shell widths are used where the shell sets them, not written out again', () => {
    expect(rule(shell, '.sidebar')).toContain('width: var(--sidebar-w)')
    expect(rule(shell, '.sidebar')).toContain('flex: 0 0 var(--sidebar-w)')
    expect(rule(vault, '.vtree')).toContain('width: var(--sidebar-w)')
    expect(rule(livechat, '.lc')).toContain('width: var(--chat-w)')
    expect(rule(livechat, '.lc')).toContain('flex: 0 0 var(--chat-w)')
    expect(rule(team, '.team-body')).toContain('grid-template-columns: var(--chat-w) minmax(0, 1fr)')
  })

  it('truncate / clamp utilities', () => {
    expect(rule(layout, '.trunc')).toContain('text-overflow: ellipsis')
    expect(rule(layout, '.clamp-2')).toContain('-webkit-line-clamp: 2')
    expect(rule(layout, '.clamp-3')).toContain('-webkit-line-clamp: 3')
    expect(rule(layout, '.clamp-5')).toContain('-webkit-line-clamp: 5')
    expect(rule(layout, '.clamp-2, .clamp-3, .clamp-5')).toContain('overflow: hidden')
  })
})

describe('layout foundation: base.css and a11y.css', () => {
  it('prose breaks at words, tokens break anywhere, headings balance', () => {
    expect(rule(base, 'body')).toContain('overflow-wrap: break-word')
    expect(rule(base, '.mono, code, .path, .hash, .url')).toContain('overflow-wrap: anywhere')
    expect(rule(base, 'h1, h2, h3, .balance')).toContain('text-wrap: balance')
    expect(rule(base, 'p, li, dd, .md')).toContain('text-wrap: pretty')
    expect(rule(base, '.prose, .md-doc, .vdoc')).toContain('max-width: var(--measure)')
  })

  it('base.css has no focus ring and no dead screen-reader duplicate (.sr-only is the live one)', () => {
    expect(base).not.toContain(':focus-visible')
    // the dead class name, spelled in two halves so a repo-wide grep for it stays at 0
    expect(base).not.toContain(['visually', 'hidden'].join('-'))
  })

  it('a11y.css owns the one focus ring, from the tokens', () => {
    const flat = squash(a11y)
    expect((flat.match(/outline: /g) ?? []).length).toBe(1)
    const ring = rule(a11y, flat.slice(0, flat.indexOf('{')).trim())
    expect(ring).toContain('outline: var(--ring)')
    expect(ring).toContain('outline-offset: var(--ring-offset)')
    expect(flat).not.toContain('var(--link)')
    expect(flat).toContain('.sr-only')
  })
})

describe('layout foundation: main.tsx import order', () => {
  const styleImports = [...main.matchAll(/import '\.\/styles\/([\w-]+\.css)'/g)].map((m) => m[1])

  it('imports layout.css after a11y.css, and last of all', () => {
    expect(styleImports).toContain('layout.css')
    expect(styleImports.indexOf('layout.css')).toBeGreaterThan(styleImports.indexOf('a11y.css'))
    expect(styleImports[styleImports.length - 1]).toBe('layout.css')
  })

  it('keeps the other global sheets in their existing order', () => {
    expect(styleImports.slice(0, -1)).toEqual([
      'fonts.css',
      'tokens.css',
      'base.css',
      'components.css',
      'shell.css',
      'screens.css',
      'library.css',
      'project.css',
      'graph.css',
      'vault.css',
      'attention.css',
      'settings.css',
      'project-extras.css',
      'start-extras.css',
      'a11y.css',
    ])
  })
})
