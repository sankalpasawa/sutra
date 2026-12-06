import { fireEvent, render, screen } from '@testing-library/react'
import { ClampText } from '../components/ui/ClampText'

const chars = (n: number): string => 'a'.repeat(n)
/** Exactly `total` characters holding exactly `breaks` newlines. */
const withBreaks = (total: number, breaks: number): string => {
  const line = chars(Math.floor((total - breaks) / (breaks + 1)))
  const t = Array.from({ length: breaks + 1 }, () => line).join('\n')
  return t + chars(total - t.length)
}

describe('ClampText with 8 lines', () => {
  it('clamps by the class clamp-8 once the text is long', () => {
    const { container } = render(<ClampText text={chars(300)} lines={8} className="msg" />)
    expect(container.querySelector('[data-clamped]')!.className).toBe('msg clamp-8')
  })

  it('a block of 8 lines or fewer is plain: 5 to 7 line breaks do not collapse it, 8 do', () => {
    for (const breaks of [5, 6, 7]) {
      const r = render(<ClampText text={withBreaks(200, breaks)} lines={8} />)
      expect(screen.queryByRole('button'), `${breaks} breaks`).toBeNull()
      r.unmount()
    }
    render(<ClampText text={withBreaks(200, 8)} lines={8} />)
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy()
  })

  it('the 5-line clamp still collapses at 5 breaks (the other users keep their number)', () => {
    render(<ClampText text={withBreaks(200, 5)} lines={5} />)
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy()
  })
})

describe('ClampText', () => {
  it('collapses 281 characters behind Show more, and Show less undoes it', () => {
    const { container } = render(<ClampText text={chars(281)} />)
    const body = container.querySelector('[data-clamped]')!
    expect(body.getAttribute('data-clamped')).toBe('true')
    expect(body.className).toContain('clamp-5')
    const btn = screen.getByRole('button', { name: 'Show more' })
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(btn)
    const open = screen.getByRole('button', { name: 'Show less' })
    expect(open.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-clamped]')!.getAttribute('data-clamped')).toBe('false')
    expect(container.querySelector('[data-clamped]')!.className).not.toContain('clamp-')
    fireEvent.click(open)
    expect(screen.getByRole('button', { name: 'Show more' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('renders exactly 280 characters plainly, with no button', () => {
    const { container } = render(<ClampText text={chars(280)} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.querySelector('[data-clamped]')!.getAttribute('data-clamped')).toBe('false')
  })

  it('does not collapse 4 line breaks but collapses 5', () => {
    const four = render(<ClampText text={withBreaks(200, 4)} />)
    expect(screen.queryByRole('button')).toBeNull()
    four.unmount()
    render(<ClampText text={withBreaks(200, 5)} />)
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy()
  })

  it('honours lines and className, and draws children in place of the text', () => {
    const { container } = render(
      <ClampText text={chars(300)} lines={3} className="msg">
        <p>rendered</p>
      </ClampText>,
    )
    const body = container.querySelector('[data-clamped]')!
    expect(body.className).toBe('msg clamp-3')
    expect(body.textContent).toBe('rendered')
  })
})
