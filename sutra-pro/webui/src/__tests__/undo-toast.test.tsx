/** The line that takes something back: ten seconds, longer while somebody is on it, and with Control Z from anywhere but a field. */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { UNDO_MS, UndoToast } from '../components/ui/Toast'

const undo = vi.fn()
const gone = vi.fn()
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))
const button = (): HTMLElement | null => screen.queryByRole('button', { name: 'Undo' })

beforeEach(() => {
  vi.useFakeTimers()
  undo.mockClear()
  gone.mockClear()
  render(
    <>
      <input aria-label="A field" />
      <button>Another</button>
      <UndoToast text="Landing page is in the archive." onUndo={undo} onGone={gone} />
    </>,
  )
})
afterEach(() => vi.useRealTimers())

it('stands there for ten seconds, says how many are left, and says once that it is gone', () => {
  expect(UNDO_MS).toBe(10_000)
  expect(screen.getByRole('status')).toHaveTextContent('Landing page is in the archive.Undo10 s')
  pass(6_000)
  expect(screen.getByRole('status')).toHaveTextContent('4 s')
  pass(3_750)
  expect(button()).toBeInTheDocument()
  expect(gone).not.toHaveBeenCalled()
  pass(20_000)
  expect(button()).toBeNull()
  expect(gone).toHaveBeenCalledTimes(1)
})

it.each([
  ['the pointer', () => fireEvent.pointerEnter(screen.getByRole('status')), () => fireEvent.pointerLeave(screen.getByRole('status'))],
  ['the keyboard', () => act(() => button()!.focus()), () => act(() => screen.getByRole('button', { name: 'Another' }).focus())],
])('waits while %s is on it', (_who, on, off) => {
  pass(8_000)
  on()
  pass(60_000)
  expect(screen.getByRole('status')).toHaveTextContent('2 s')
  off()
  pass(2_500)
  expect(gone).toHaveBeenCalledTimes(1)
})

it('Control Z takes it back from anywhere; in a field it is the undo of the field, and after the ten seconds it does nothing', () => {
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'A field' }), { key: 'z', ctrlKey: true })
  fireEvent.keyDown(document.body, { key: 'z' })
  expect(undo).not.toHaveBeenCalled()
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
  expect(undo).toHaveBeenCalledTimes(1)
  pass(20_000)
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
  expect(undo).toHaveBeenCalledTimes(1)
})
