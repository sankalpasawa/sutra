/** How the parts that all pages share move (motion/transitions.ts): what comes in fades, what stays is never mounted anew, and the pick in Settings, Look holds. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { Dialog } from '../components/ui/Dialog'
import { Menu } from '../components/ui/Menu'
import { Page, SidePanel } from '../components/ui/Page'
import { setMotion } from '../lib/theme'
import type { Motion } from '../lib/theme'
import { Movement } from '../motion/Movement'

const seen = (el: Element | null): number => Number((el as HTMLElement).style.opacity || 1)
const moves = (motion: Motion, el: ReactElement): ReturnType<typeof render> => {
  setMotion(motion)
  return render(<MemoryRouter><Movement>{el}</Movement></MemoryRouter>)
}
afterEach(() => {
  cleanup()
  setMotion('system')
})

function Two({ still }: { still?: string }): ReactElement {
  const [tab, setTab] = useState('map')
  return (
    <Page label="A page" title="A page" shows={tab} actions={<button onClick={() => setTab((t) => (t === 'plan' ? 'map' : 'plan'))}>Plan</button>}>
      <canvas data-testid="drawn" />
      <p>{tab}{still}</p>
    </Page>
  )
}

it('the body of a page fades in when another tab opens, and nothing in it is mounted anew', async () => {
  moves('all', <Two />)
  const drawn = screen.getByTestId('drawn'), body = drawn.parentElement as HTMLElement
  body.scrollTop = 40
  expect(seen(body)).toBe(1)
  for (const turn of ['the first', 'the second']) {
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
    await waitFor(() => expect(seen(body), turn).toBeLessThan(1))
    await waitFor(() => expect(seen(body)).toBe(1))
  }
  expect(screen.getByTestId('drawn')).toBe(drawn)
  expect(body.scrollTop).toBe(40)
})

it('news on the open tab moves nothing', async () => {
  const { rerender } = moves('all', <Two />)
  const body = screen.getByTestId('drawn').parentElement
  for (const more of [' one', ' two']) {
    rerender(<MemoryRouter><Movement><Two still={more} /></Movement></MemoryRouter>)
    await new Promise((done) => setTimeout(done, 40))
    expect(seen(body)).toBe(1)
  }
})

const panel = (label: string): ReactElement => <MemoryRouter><Movement><SidePanel label={label} title={label}>Words</SidePanel></Movement></MemoryRouter>
it('a panel comes in from the right, and only its words fade when it shows something else', async () => {
  setMotion('all')
  const { rerender } = render(panel('Step 1'))
  const side = screen.getByRole('complementary')
  expect(side.style.transform).toBe('translateX(8px)')
  expect(seen(side)).toBe(0)
  await waitFor(() => expect(side.style.transform).toBe('none'))
  rerender(panel('Step 2'))
  await waitFor(() => expect(seen(screen.getByText('Words'))).toBeLessThan(1))
  expect(screen.getByRole('complementary')).toBe(side)
  expect(seen(side)).toBe(1)
})

const items = [{ label: 'Rename', onPick: () => undefined }]
const menu = <Menu label="Options" items={items} trigger={(p) => <button {...p}>More</button>} />
it.each([['all', 0], ['little', 0], ['none', 1]] as const)('with %s movement a window and a menu begin at %i', async (motion, begin) => {
  moves(motion, <>{menu}<Dialog title="Delete it?" onClose={() => undefined} /></>)
  const box = screen.getByRole('dialog')
  expect(seen(box)).toBe(begin)
  fireEvent.click(screen.getByRole('button', { name: 'More' }))
  expect(seen(screen.getByRole('menu'))).toBe(begin)
  await waitFor(() => expect(seen(box)).toBe(1))
})

it('with no movement another tab is there at once', async () => {
  moves('none', <Two />)
  const body = screen.getByTestId('drawn').parentElement
  fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
  for (let i = 0; i < 4; i++) {
    expect(seen(body)).toBe(1)
    await new Promise((done) => setTimeout(done, 16))
  }
})

it('Escape while a window still comes in closes it once and gives the focus back', () => {
  const closed = vi.fn()
  function Ask(): ReactElement {
    const [open, setOpen] = useState(false)
    return <><button onClick={() => setOpen(true)}>Delete</button>{open && <Dialog title="Delete it?" onClose={() => (closed(), setOpen(false))} />}</>
  }
  moves('all', <Ask />)
  const button = screen.getByRole('button', { name: 'Delete' })
  button.focus()
  fireEvent.click(button)
  const box = screen.getByRole('dialog')
  expect(seen(box)).toBe(0)
  expect(box).toHaveFocus()
  fireEvent.keyDown(box, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(button).toHaveFocus()
  expect(closed).toHaveBeenCalledTimes(1)
})
