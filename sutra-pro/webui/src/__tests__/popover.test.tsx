/** Where a small window opens. jsdom has no layout, so the sizes are given. */
import { fireEvent, render, screen } from '@testing-library/react'
import { Popover } from '../components/ui/Popover'

const WINDOW = { innerWidth: 1000, innerHeight: 600 }
const real = { innerWidth: window.innerWidth, innerHeight: window.innerHeight }
/** A button at `top` and `left`, a window of `high` px, and a box around the button that ends at 700. */
function open(button: { top: number; left: number }, high: number, within?: string): CSSStyleDeclaration {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(high)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'BUTTON' ? new DOMRect(button.left, button.top, 80, 32) : new DOMRect(100, 100, 600, 150)
  })
  render(
    <div className="around">
      <Popover label="More" width={300} align="start" within={within} trigger={(p) => <button {...p}>Open</button>}>
        {() => <input aria-label="A name" />}
      </Popover>
    </div>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Open' }))
  return screen.getByRole('dialog', { name: 'More' }).style
}
beforeEach(() => void Object.assign(window, WINDOW))
afterEach(() => {
  vi.restoreAllMocks()
  Object.assign(window, real)
})

it('opens under its button when the whole of it fits there', () => {
  expect(open({ top: 100, left: 50 }, 200)).toMatchObject({ left: '50px', top: '136px', bottom: '', maxHeight: '456px' })
})
it('else on the side with more room, and scrolls in that room', () => {
  expect(open({ top: 400, left: 50 }, 500)).toMatchObject({ top: '', bottom: '204px', maxHeight: '388px' })
})
it('stays under its button when there is more room there, though not all of it fits', () => {
  expect(open({ top: 200, left: 50 }, 500)).toMatchObject({ top: '236px', bottom: '', maxHeight: '356px' })
})
it('ends with the window', () => {
  expect(open({ top: 100, left: 900 }, 200)).toMatchObject({ left: '692px' })
})
it('ends with the box that it belongs to', () => {
  expect(open({ top: 100, left: 600 }, 200, '.around')).toMatchObject({ left: '400px' })
})
