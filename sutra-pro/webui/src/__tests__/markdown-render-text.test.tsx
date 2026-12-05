import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Markdown } from '../components/chat/markdown'

const mark = (s: string): ReactNode => <mark>{s}</mark>

describe('Markdown renderText', () => {
  it('runs on plain-text runs, in paragraphs, lists, headings and tables', () => {
    const { container } = render(<Markdown text={'# Head\n\nplain\n\n- item\n\n| A |\n|---|\n| cell |'} renderText={mark} />)
    const marked = Array.from(container.querySelectorAll('mark')).map((m) => m.textContent)
    expect(marked).toEqual(['Head', 'plain', 'item', 'A', 'cell'])
  })

  it('never runs inside code spans or fenced code', () => {
    const { container } = render(<Markdown text={'a `inline` b\n\n```\nfenced\n```'} renderText={mark} />)
    expect(Array.from(container.querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['a ', ' b'])
    expect(container.querySelector('code.md-code')?.querySelector('mark')).toBeNull()
    expect(container.querySelector('pre')?.querySelector('mark')).toBeNull()
    expect(container.querySelector('pre')?.textContent).toBe('fenced')
  })

  it('reaches plain text inside bold and italic, but not their marks', () => {
    const { container } = render(<Markdown text={'x **bold** y'} renderText={mark} />)
    expect(container.querySelector('strong mark')?.textContent).toBe('bold')
    expect(container.textContent).toBe('x bold y')
  })

  it('renders the same text with no decoration when renderText is absent', () => {
    const { container } = render(<Markdown text={'x **bold** y'} />)
    expect(container.querySelector('mark')).toBeNull()
    expect(container.textContent).toBe('x bold y')
  })

  it('adds the className to the root', () => {
    const { container } = render(<Markdown text="hi" className="md-doc" />)
    expect(container.firstElementChild?.className).toBe('md md-doc')
  })
})

describe('Markdown /p/prj_ project link', () => {
  const inRouter = (text: string): HTMLElement =>
    render(
      <MemoryRouter>
        <Markdown text={text} renderText={mark} />
      </MemoryRouter>,
    ).container

  it('turns the exact shape into ONE in-app link to the plan page', () => {
    const c = inRouter('Open it: /p/prj_0123456789ab.')
    const links = c.querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute('href')).toBe('/project/prj_0123456789ab')
    expect(links[0].textContent).toBe('Open the project')
    expect(c.textContent).toBe('Open it: Open the project.')
  })

  it('links a plan id at the start of a line, in a list item and next to bold', () => {
    const c = inRouter('/p/prj_0123456789ab\n\n- see /p/prj_aaaaaaaaaaaa now\n\n**/p/prj_bbbbbbbbbbbb**')
    expect(Array.from(c.querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual([
      '/project/prj_0123456789ab',
      '/project/prj_aaaaaaaaaaaa',
      '/project/prj_bbbbbbbbbbbb',
    ])
  })

  it('keeps look-alikes as plain text', () => {
    for (const text of ['/p/prj_xyz', 'http://h/p/prj_0123456789ab', 'x/p/prj_0123456789abcd', '/p/prj_0123456789AB', '/p/prj_0123456789a', '/p/prj_0123456789ab/more']) {
      const c = inRouter(text)
      expect(c.querySelector('a'), text).toBeNull()
      expect(c.textContent, text).toBe(text)
    }
  })

  it('does not link inside a code span', () => {
    const c = inRouter('`/p/prj_0123456789ab`')
    expect(c.querySelector('a')).toBeNull()
    expect(c.querySelector('code')?.textContent).toBe('/p/prj_0123456789ab')
  })

  it('still decorates the text around the link', () => {
    const c = inRouter('before /p/prj_0123456789ab after')
    expect(Array.from(c.querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['before ', ' after'])
  })
})
