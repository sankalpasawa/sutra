/** FIX-WEB-SHELL 7: CopyButton's aria-label hides its visible "Copied" / "Copy failed" from a screen reader, and nothing announced the result,
 *  so a rejected clipboard write was silent. The result is now said in a polite live region that is in the page before it speaks. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CopyButton } from '../components/ui/CopyButton'

const realClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function clipboard(write: (text: string) => Promise<void>): { writes: string[] } {
  const writes: string[] = []
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string) => {
        writes.push(text)
        return write(text)
      },
    },
  })
  return { writes }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  if (realClipboard) Object.defineProperty(navigator, 'clipboard', realClipboard)
  else delete (navigator as unknown as Record<string, unknown>).clipboard
})

const region = (): HTMLElement => document.querySelector('[aria-live="polite"]') as HTMLElement
const press = async (): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button'))
  })
}

describe('CopyButton says what happened to a screen reader', () => {
  it('has a polite, empty live region before anything is copied, and the button keeps its name and its visible word', () => {
    clipboard(() => Promise.resolve())
    render(<CopyButton label="Event 12" value="abc" />)
    expect(region()).toHaveAttribute('aria-live', 'polite')
    expect(region()).toHaveAttribute('aria-atomic', 'true')
    expect(region().textContent).toBe('')
    expect(region()).toHaveClass('sr-only')
    expect(screen.getByRole('button')).toHaveAccessibleName('Copy the event 12')
    expect(screen.getByRole('button').textContent).toBe('Copy')
  })

  it('a copy that worked announces "Copied", writes exactly the value, and the visible label says Copied too', async () => {
    const { writes } = clipboard(() => Promise.resolve())
    render(<CopyButton label="Claude Code command" value="cd ~/work && claude --resume abc" text="Open in Claude Code" ariaLabel="Open in Claude Code: copy the command" />)
    await press()
    expect(writes).toEqual(['cd ~/work && claude --resume abc'])
    expect(region().textContent).toBe('Copied')
    expect(screen.getByRole('button').textContent).toBe('Copied')
    expect(screen.getByRole('button')).toHaveAccessibleName('Open in Claude Code: copy the command')
  })

  it('a rejected clipboard write announces "Copy failed" instead of staying silent', async () => {
    clipboard(() => Promise.reject(new Error('denied')))
    render(<CopyButton label="Event 12" value="abc" />)
    await press()
    expect(region().textContent).toBe('Copy failed')
    expect(screen.getByRole('button').textContent).toBe('Copy failed')
  })

  it('no clipboard at all is "Copy failed" too', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    render(<CopyButton label="Event 12" value="abc" />)
    await press()
    expect(region().textContent).toBe('Copy failed')
  })

  it('after 1.4 s the region is empty again and the button says Copy', async () => {
    vi.useFakeTimers()
    clipboard(() => Promise.resolve())
    render(<CopyButton label="Event 12" value="abc" />)
    await press()
    expect(region().textContent).toBe('Copied')
    await act(async () => {
      vi.advanceTimersByTime(1399)
    })
    expect(region().textContent).toBe('Copied')
    await act(async () => {
      vi.advanceTimersByTime(2)
    })
    expect(region().textContent).toBe('')
    expect(screen.getByRole('button').textContent).toBe('Copy')
  })

  it('the region is one element that stays in the page (it is the same node before and after the announcement)', async () => {
    clipboard(() => Promise.resolve())
    render(<CopyButton label="Event 12" value="abc" />)
    const before = region()
    await press()
    expect(region()).toBe(before)
  })
})
