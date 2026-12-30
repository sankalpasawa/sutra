import { render } from '@testing-library/react'
import { Icon } from '../components/ui/Icon'

/** Icon snaps every requested size onto the 12/14/16/18/20 scale. */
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

  it('defaults to 16 and keeps the style of its caller', () => {
    const { container } = render(<Icon name="plus" style={{ color: 'red' }} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('16')
    expect(svg.style.color).toBe('red')
  })
})
