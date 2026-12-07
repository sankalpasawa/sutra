/** FEAT-DOCS, the document viewer: a Markdown document reads rendered or as its source and has an outline that jumps to a section (keyboard
 *  reachable); code has its line numbers in a column of their own. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeBody, TextBody } from '../components/ui/FileBody'

afterEach(cleanup)

const DOC = '# Agent product requirements\n\n## Problem\n\nMail goes quiet.\n\n## Users\n\nThe lead.\n\n```\n# not a heading\n```\n'

describe('a Markdown document: Read | Markdown', () => {
  it('starts rendered, and "Markdown" shows the raw text in a pre with data-raw (no heading drawn), and "Read" comes back', () => {
    render(<TextBody kind="markdown" text={DOC} file="prd.md" />)
    expect(screen.getByRole('button', { name: 'Read' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Markdown' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('heading', { name: 'Problem' })).toBeInTheDocument()
    expect(document.querySelector('[data-raw]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
    const raw = document.querySelector('pre[data-raw]')!
    expect(raw.textContent).toBe(DOC)
    expect(screen.queryByRole('heading', { name: 'Problem' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Markdown' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Read' }))
    expect(screen.getByRole('heading', { name: 'Problem' })).toBeInTheDocument()
    expect(document.querySelector('[data-raw]')).toBeNull()
  })
})

describe('the outline ("On this page")', () => {
  it('is closed to start, names the headings the page drew (not a "#" line inside a code block), and is not drawn for the source view', () => {
    render(<TextBody kind="markdown" text={DOC} file="prd.md" />)
    const nav = screen.getByRole('navigation', { name: 'On this page' })
    const toggle = within(nav).getByRole('button', { name: /On this page/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(within(nav).getAllByRole('button').slice(1).map((b) => b.textContent)).toEqual(['Agent product requirements', 'Problem', 'Users'])
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
    expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull()
  })

  it('an entry scrolls its own heading into view and puts the keyboard on it', () => {
    const scroll = vi.fn()
    const proto = HTMLElement.prototype as unknown as { scrollIntoView?: () => void }
    const before = proto.scrollIntoView
    proto.scrollIntoView = scroll
    try {
      render(<TextBody kind="markdown" text={DOC} file="prd.md" />)
      fireEvent.click(within(screen.getByRole('navigation', { name: 'On this page' })).getByRole('button', { name: /On this page/ }))
      fireEvent.click(within(screen.getByRole('navigation', { name: 'On this page' })).getByRole('button', { name: 'Users' }))
      const users = screen.getByRole('heading', { name: 'Users' })
      expect(scroll).toHaveBeenCalledTimes(1)
      expect(scroll.mock.contexts[0]).toBe(users)
      expect(document.activeElement).toBe(users)
    } finally {
      proto.scrollIntoView = before
    }
  })

  it('a document with fewer than two headings has no outline', () => {
    render(<TextBody kind="markdown" text={'# Only one\n\nText.'} file="a.md" />)
    expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull()
  })
})

describe('code', () => {
  it('has a column of line numbers (aria-hidden, apart from the code), one per line, and a trailing newline is not a line', () => {
    const { container } = render(<CodeBody text={'import os\n\nprint(1)\n'} />)
    const gutter = container.querySelector('.tr-gutter')!
    expect(gutter.textContent).toBe('1\n2\n3')
    expect(gutter.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('.tr-codetext')!.textContent).toBe('import os\n\nprint(1)\n')
  })

  it('a .py file in the shared viewer is shown with its numbers; JSON and plain text are not', () => {
    const { container, rerender } = render(<TextBody kind="code" text={'a = 1\nb = 2'} file="x.py" />)
    expect(container.querySelector('.tr-gutter')!.textContent).toBe('1\n2')
    rerender(<TextBody kind="json" text={'{"a":1}'} file="x.json" />)
    expect(container.querySelector('.tr-gutter')).toBeNull()
    rerender(<TextBody kind="text" text={'one\ntwo'} file="x.txt" />)
    expect(container.querySelector('.tr-gutter')).toBeNull()
  })
})
