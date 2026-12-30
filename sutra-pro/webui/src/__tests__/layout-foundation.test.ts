import tokens from '../styles/tokens.css?raw'
import layout from '../styles/layout.css?raw'
import base from '../styles/base.css?raw'
import a11y from '../styles/a11y.css?raw'
import sidebar from '../styles/sidebar.css?raw'
import chat from '../styles/chat.css?raw'
import markdown from '../styles/markdown.css?raw'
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
  '--control-h-sm': '28px',
  '--control-h': '32px',
  '--control-pad-x': '12px',
  '--sidebar-w': '248px',
  '--sidebar-w-collapsed': '56px',
  '--chat-w': '360px',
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
  it('icons do not shrink', () => {
    expect(rule(layout, '.icon')).toContain('flex: none')
    expect(rule(layout, '.icon')).toContain('vertical-align: -0.125em')
  })

  it('the shell widths are used where the shell sets them, not written out again', () => {
    expect(rule(sidebar, '.sidebar')).toContain('width: var(--sidebar-w)')
    expect(rule(sidebar, '.sidebar.collapsed')).toContain('width: var(--sidebar-w-collapsed)')
    expect(rule(chat, '.chat.col')).toContain('width: var(--chat-w)')
    expect(rule(chat, '.chat-strip')).toContain('width: var(--chat-w-folded)')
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
    expect(rule(base, 'code')).toContain('overflow-wrap: anywhere')
    expect(rule(base, 'h1, h2, h3')).toContain('text-wrap: balance')
    expect(rule(base, 'p, li, dd, .md')).toContain('text-wrap: pretty')
    expect(rule(markdown, '.md-doc')).toContain('max-width: var(--measure)')
  })

  it('base.css has no focus ring and no dead screen-reader duplicate (.sr-only is the live one)', () => {
    expect(base).not.toContain(':focus-visible')
    // the dead class name, spelled in two halves so a repo-wide grep for it stays at 0
    expect(base).not.toContain(['visually', 'hidden'].join('-'))
  })

  it('a11y.css owns the one focus ring, from the tokens', () => {
    const flat = squash(a11y)
    // A page that was jumped to has no ring round the whole of it: a rule that says `none` draws none.
    expect((flat.match(/outline: (?!none)/g) ?? []).length).toBe(1)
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
      'kit.css',
      'shell.css',
      'screens.css',
      'settings.css',
      'a11y.css',
    ])
  })
})
