import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Disclosure } from '../components/ui/Disclosure'

/** The one disclosure primitive (D530): closed on mount, `reveal` only ever opens. */

// framer-motion measures a fold's `height: auto` and puts the scroll back; jsdom has no scrollTo
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

const header = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name })

describe('Disclosure: closed on mount', () => {
  it('renders aria-expanded="false" and mounts no children', () => {
    render(
      <Disclosure title="Vault">
        <p>the secret body</p>
      </Disclosure>,
    )
    expect(header('Vault')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('the secret body')).not.toBeInTheDocument()
  })

  it('has no defaultOpen: a stray defaultOpen prop does not open it', () => {
    const stray = { defaultOpen: true } as Record<string, unknown>
    render(
      <Disclosure title="Vault" {...stray}>
        <p>the secret body</p>
      </Disclosure>,
    )
    expect(header('Vault')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('the secret body')).not.toBeInTheDocument()
  })

  it('lazy (the default): closed children are not mounted; lazy={false} keeps them mounted but hidden', () => {
    const { rerender } = render(
      <Disclosure title="A">
        <p>lazy child</p>
      </Disclosure>,
    )
    expect(screen.queryByText('lazy child')).not.toBeInTheDocument()
    rerender(
      <Disclosure title="A" lazy={false}>
        <p>lazy child</p>
      </Disclosure>,
    )
    const child = screen.getByText('lazy child')
    expect(child.closest('[role="region"]')).toHaveAttribute('hidden')
  })
})

describe('Disclosure: toggling', () => {
  it('the header is a native button, so Enter and Space activate it as the browser defines; a click toggles it', async () => {
    render(
      <Disclosure title="Vault">
        <p>body</p>
      </Disclosure>,
    )
    const btn = header('Vault')
    // jsdom does not turn Enter/Space on a <button> into a click; what makes them work is that it IS a native button
    expect(btn.tagName).toBe('BUTTON')
    expect(btn).toHaveAttribute('type', 'button')

    fireEvent.click(btn)
    expect(btn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('body')).toBeInTheDocument()

    fireEvent.click(btn)
    expect(btn).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(screen.queryByText('body')).not.toBeInTheDocument())
  })

  it('aria-controls is the panel id, and the panel is a region labelled by the header', () => {
    render(
      <Disclosure title="Vault">
        <p>body</p>
      </Disclosure>,
    )
    const btn = header('Vault')
    fireEvent.click(btn)
    const panel = screen.getByRole('region')
    expect(btn.getAttribute('aria-controls')).toBe(panel.id)
    expect(panel.id).not.toBe('')
    expect(panel).toHaveAttribute('aria-labelledby', btn.id)
  })

  it('closed (lazy or not) aria-controls still names a role=region element in the DOM; it is hidden and holds no children', async () => {
    render(
      <>
        <Disclosure title="Lazy">
          <p>lazy body</p>
        </Disclosure>
        <Disclosure title="Kept" lazy={false}>
          <p>kept body</p>
        </Disclosure>
      </>,
    )
    for (const name of ['Lazy', 'Kept']) {
      const btn = header(name)
      const panel = document.getElementById(btn.getAttribute('aria-controls') ?? '')
      expect(panel, `${name}: aria-controls resolves`).not.toBeNull()
      expect(panel).toHaveAttribute('role', 'region')
      expect(panel).toHaveAttribute('aria-labelledby', btn.id)
      expect(panel).toHaveAttribute('hidden')
    }
    expect(screen.queryByText('lazy body')).not.toBeInTheDocument()
    const lazyBtn = header('Lazy')
    fireEvent.click(lazyBtn)
    const panel = document.getElementById(lazyBtn.getAttribute('aria-controls') ?? '')
    expect(panel).not.toHaveAttribute('hidden')
    expect(panel).toContainElement(screen.getByText('lazy body'))
    fireEvent.click(lazyBtn)
    await waitFor(() => expect(screen.queryByText('lazy body')).not.toBeInTheDocument())
    // after the closing tween the same element is still there, hidden again
    await waitFor(() => expect(document.getElementById(lazyBtn.getAttribute('aria-controls') ?? '')).toHaveAttribute('hidden'))
  })

  it('shows the title with its count, and tells the caller when it toggles', () => {
    const seen: boolean[] = []
    render(
      <Disclosure title="Templates" meta={116} onOpenChange={(o) => seen.push(o)}>
        <p>body</p>
      </Disclosure>,
    )
    expect(header(/Templates/)).toHaveTextContent('116')
    fireEvent.click(header(/Templates/))
    fireEvent.click(header(/Templates/))
    expect(seen).toEqual([true, false])
  })

  it('controlled: follows the caller state, which starts closed', () => {
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <Disclosure title="Ctl" open={open} onOpenChange={setOpen}>
          <p>controlled body</p>
        </Disclosure>
      )
    }
    render(<Host />)
    expect(header('Ctl')).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(header('Ctl'))
    expect(header('Ctl')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('controlled body')).toBeInTheDocument()
  })
})

describe('Disclosure: reveal only ever opens', () => {
  const Pair = ({ a, b }: { a: boolean; b: boolean }) => (
    <>
      <Disclosure title="Alpha" reveal={a}>
        <p>alpha body</p>
      </Disclosure>
      <Disclosure title="Beta" reveal={b}>
        <p>beta body</p>
      </Disclosure>
    </>
  )

  it('reveal true on mount opens it', () => {
    render(
      <Disclosure title="Alpha" reveal>
        <p>alpha body</p>
      </Disclosure>,
    )
    expect(header('Alpha')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('alpha body')).toBeInTheDocument()
  })

  it('flipping to true opens; going back to false and true again never closes; the person can close it', () => {
    const { rerender } = render(<Pair a={false} b={false} />)
    expect(header('Alpha')).toHaveAttribute('aria-expanded', 'false')

    rerender(<Pair a b={false} />)
    expect(header('Alpha')).toHaveAttribute('aria-expanded', 'true')

    rerender(<Pair a={false} b={false} />)
    expect(header('Alpha')).toHaveAttribute('aria-expanded', 'true')
    rerender(<Pair a b={false} />)
    expect(header('Alpha')).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(header('Alpha'))
    expect(header('Alpha')).toHaveAttribute('aria-expanded', 'false')
    // a re-render that keeps reveal true does not undo the person's own close
    rerender(<Pair a b={false} />)
    expect(header('Alpha')).toHaveAttribute('aria-expanded', 'false')
  })

  it('does not open a sibling', () => {
    const { rerender } = render(<Pair a={false} b={false} />)
    rerender(<Pair a b={false} />)
    expect(header('Alpha')).toHaveAttribute('aria-expanded', 'true')
    expect(header('Beta')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('beta body')).not.toBeInTheDocument()
  })

  it('controlled: a reveal asks the caller to open, once per flip', () => {
    const asked: boolean[] = []
    function Host({ reveal }: { reveal: boolean }) {
      const [open, setOpen] = useState(false)
      return (
        <Disclosure
          title="Ctl"
          open={open}
          reveal={reveal}
          onOpenChange={(o) => {
            asked.push(o)
            setOpen(o)
          }}
        >
          <p>b</p>
        </Disclosure>
      )
    }
    const { rerender } = render(<Host reveal={false} />)
    expect(asked).toEqual([])
    rerender(<Host reveal />)
    expect(header('Ctl')).toHaveAttribute('aria-expanded', 'true')
    act(() => {
      fireEvent.click(header('Ctl'))
    })
    expect(header('Ctl')).toHaveAttribute('aria-expanded', 'false')
    rerender(<Host reveal />) // still true: not a new reveal
    expect(header('Ctl')).toHaveAttribute('aria-expanded', 'false')
    expect(asked).toEqual([true, false])
  })
})
