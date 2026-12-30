import { render } from '@testing-library/react'
import { MarkedLine, Markdown, parseBlocks, parseInline, holdStreaming } from '../components/chat/markdown'

describe('markdown block parse', () => {
  it('parses headings, rules, fenced code, quotes', () => {
    const b = parseBlocks('# Title\n\n---\n\n```\ncode()\n```\n\n> a quote')
    expect(b[0]).toMatchObject({ t: 'h', level: 1, text: 'Title' })
    expect(b[1]).toMatchObject({ t: 'hr' })
    expect(b[2]).toMatchObject({ t: 'code', text: 'code()' })
    expect(b[3].t).toBe('quote')
  })

  it('parses a table with alignment', () => {
    const b = parseBlocks('| A | B |\n|:-:|--:|\n| 1 | 2 |')
    expect(b[0]).toMatchObject({ t: 'table', head: ['A', 'B'], aligns: ['c', 'r'], rows: [['1', '2']] })
  })

  it('nests lists by indent', () => {
    const b = parseBlocks('- one\n  - sub\n- two')
    expect(b[0].t).toBe('list')
    if (b[0].t === 'list') {
      expect(b[0].items).toHaveLength(2)
      expect(b[0].items[0].children[0].lines[0]).toBe('sub')
    }
  })
})

describe('inline parse', () => {
  it('reads code, bold, italic and strikethrough', () => {
    expect(parseInline('a `code` b')).toEqual([{ k: 'text', v: 'a ' }, { k: 'code', v: 'code' }, { k: 'text', v: ' b' }])
    const strong = parseInline('**bold**')
    expect(strong[0]).toMatchObject({ k: 'strong' })
    expect(parseInline('~~gone~~')[0]).toMatchObject({ k: 'del' })
  })

  it('does not italicise underscores inside words (two ids, snake_case)', () => {
    expect(parseInline('a prj_one and prj_two')).toEqual([{ k: 'text', v: 'a prj_one and prj_two' }])
    expect(parseInline('snake_case_name')).toEqual([{ k: 'text', v: 'snake_case_name' }])
    expect(parseInline('x__y__z')).toEqual([{ k: 'text', v: 'x__y__z' }])
    expect(parseInline('a __init__ b')[1]).toMatchObject({ k: 'strong' })
    expect(parseInline('say _this_ now')[1]).toMatchObject({ k: 'em' })
  })

  it('leaves the underscores of a file name alone, and still reads the marks around words', () => {
    for (const name of ['__name__.py', 'app/__init__.py', 'Open __main__.py now', '_build_.log']) expect(parseInline(name)).toEqual([{ k: 'text', v: name }])
    expect(parseInline('This is __bold__.')).toEqual([{ k: 'text', v: 'This is ' }, { k: 'strong', v: [{ k: 'text', v: 'bold' }] }, { k: 'text', v: '.' }])
  })
  it('keeps a backslash-escaped mark as plain text', () => {
    expect(parseInline('\\*not italic\\*')).toEqual([{ k: 'text', v: '*not italic*' }])
  })
})

describe('Markdown render — formatted, never HTML', () => {
  it('renders lists, tables, code and inline marks as elements', () => {
    const { container } = render(<Markdown text={'# H\n\n- a\n- b\n\n`x` and **y**'} />)
    expect(container.querySelector('h3')?.textContent).toBe('H')
    expect(container.querySelectorAll('ul li')).toHaveLength(2)
    expect(container.querySelector('code')?.textContent).toBe('x')
    expect(container.querySelector('strong')?.textContent).toBe('y')
  })

  it('never turns a model\'s angle brackets into real elements (no injection)', () => {
    const { container } = render(<Markdown text={'<img src=x onerror=alert(1)> and [link](http://evil.test)'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>')
    expect(container.textContent).toContain('[link](http://evil.test)')
  })

  it('needs no Router unless a project link is present (look-alikes stay text)', () => {
    const { container } = render(<Markdown text={'ids: /p/prj_xyz and http://h/p/prj_0123456789ab'} />)
    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toBe('ids: /p/prj_xyz and http://h/p/prj_0123456789ab')
  })

  it('draws the marks of one line, for a title or a choice, without a block around it', () => {
    const { container } = render(<MarkedLine text="Run `python -m pulse` **once**" />)
    expect(container.innerHTML).toBe('Run <code class="md-code">python -m pulse</code> <strong>once</strong>')
  })

  it('holds a reshaping table tail while streaming', () => {
    expect(holdStreaming('intro\n| A | B')).toBe('intro\n')
    expect(holdStreaming('done\n')).toBe('done\n')
  })
})

describe('a list inside a list', () => {
  /** Every list of the page as "ol 1(…)" and "ul(…)", in the order of the page. */
  const shape = (el: Element): string =>
    [...el.children]
      .filter((c) => /^(OL|UL)$/.test(c.tagName))
      .map((l) => `${l.tagName === 'OL' ? `ol ${l.getAttribute('start') ?? 1}` : 'ul'}(${[...l.children].map((li) => `${li.childNodes[0].textContent}${shape(li)}`).join(' ')})`)
      .join('')
  const drawn = (text: string): string => {
    const { container, unmount } = render(<Markdown text={text} />)
    const out = shape(container.querySelector('.md')!)
    unmount()
    return out
  }

  it('stands lines of the same indent beside each other, at every level', () => {
    expect(drawn('- a\n  - b\n  - c\n    - d\n    - e\n  - f\n- g')).toBe('ul(aul(b cul(d e) f) g)')
    expect(drawn('  - a\n  - b\n- c')).toBe('ul(a b c)') // the first line may stand further in
    expect(drawn('- a\n    - b\n  - c')).toBe('ul(aul(b c))')
  })

  it('gives an inner list its own kind, and a list of another kind its own numbers', () => {
    expect(drawn('1. Read the prices\n   - from the page\n   - from the mail\n2. Put them in a table')).toBe('ol 1(Read the pricesul(from the page from the mail) Put them in a table)')
    expect(drawn('- a\n  1. b\n  2. c')).toBe('ul(aol 1(b c))')
    expect(drawn('1. a\n2. b\n- c\n- d\n3. e')).toBe('ol 1(a b)ul(c d)ol 3(e)')
    expect(drawn('- a\n  4. b\n  5. c')).toBe('ul(aol 4(b c))')
  })

  it('keeps every line of a list that is deeper than it can nest', () => {
    const deep = drawn(Array.from({ length: 12 }, (_, i) => `${'  '.repeat(i)}- p${i}`).join('\n'))
    for (let i = 0; i < 12; i += 1) expect(deep).toContain(`p${i}`)
  })
})
