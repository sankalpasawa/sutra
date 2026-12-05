import { render, screen } from '@testing-library/react'
import { BadgeAnchor } from '../components/ui/BadgeAnchor'

describe('BadgeAnchor', () => {
  it('puts the icon first and the count dot inside the anchor, labelled "2 waiting"', () => {
    const { container } = render(<BadgeAnchor icon="bell" count={2} />)
    const anchor = container.querySelector('.badge-anchor')!
    expect(anchor).toBeTruthy()
    const kids = Array.from(anchor.children)
    expect(kids.map((k) => k.tagName.toLowerCase())).toEqual(['svg', 'span'])
    expect(kids[1].classList.contains('badge-dot')).toBe(true)
    expect(kids[1].textContent).toBe('2')
    expect(screen.getByLabelText('2 waiting')).toBe(kids[1])
  })

  it('names what is counted when a label is given', () => {
    render(<BadgeAnchor icon="bell" count={3} label="need you" />)
    expect(screen.getByLabelText('3 need you')).toBeTruthy()
  })

  it('draws no dot at 0', () => {
    const { container } = render(<BadgeAnchor icon="bell" count={0} />)
    expect(container.querySelector('.badge-anchor svg')).toBeTruthy()
    expect(container.querySelector('.badge-dot')).toBeNull()
  })
})
