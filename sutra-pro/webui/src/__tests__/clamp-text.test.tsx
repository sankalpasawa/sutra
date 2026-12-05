import { fireEvent, render, screen } from '@testing-library/react'
import { ClampText } from '../components/ui/ClampText'

const chars = (n: number): string => 'a'.repeat(n)
/** Exactly `total` characters holding exactly `breaks` newlines. */
const withBreaks = (total: number, breaks: number): string => {
  const line = chars(Math.floor((total - breaks) / (breaks + 1)))
  const t = Array.from({ length: breaks + 1 }, () => line).join('\n')
  return t + chars(total - t.length)
}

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
