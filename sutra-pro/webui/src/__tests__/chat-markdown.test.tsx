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
