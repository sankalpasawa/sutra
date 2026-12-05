import { render } from '@testing-library/react'
import { Icon } from '../components/ui/Icon'

/** Icon snaps every requested size onto the 12/14/16/18/20 scale and writes the
 *  px size to --ic so .ic-lines can centre it on the first text line. */
describe('Icon scale', () => {
  const table: [number, number][] = [
    [10, 12],
    [12, 12],
    [13, 14],
    [14, 14],
    [15, 16],
    [16, 16],
    [18, 18],
    [20, 20],
    [22, 20],
  ]

  it.each(table)('size %i renders at %i', (asked, drawn) => {
    const { container } = render(<Icon name="bell" size={asked} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe(String(drawn))
    expect(svg.getAttribute('height')).toBe(String(drawn))
  })

  it.each(table)('size %i sets --ic to its snapped px', (asked, drawn) => {
    const { container } = render(<Icon name="bell" size={asked} />)
    expect(container.querySelector('svg')!.style.getPropertyValue('--ic')).toBe(`${drawn}px`)
  })

  it('defaults to 18 and keeps a caller style next to --ic', () => {
    const { container } = render(<Icon name="plus" style={{ color: 'red' }} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('18')
    expect(svg.style.getPropertyValue('--ic')).toBe('18px')
    expect(svg.style.color).toBe('red')
  })
})
