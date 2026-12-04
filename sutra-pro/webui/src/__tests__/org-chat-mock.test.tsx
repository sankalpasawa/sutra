import { render, screen, fireEvent, renderHook, act } from '@testing-library/react'
import { LIVE } from '../api/config'
import { useOrgChat } from '../hooks/useOrgChat'
import { OrgChat } from '../screens/start/OrgChat'

// This file does NOT mock ../api/config, so LIVE is its real value in tests. The org chat
// must work with no backend (vite dev / tests) and must open no network — RULE 1 and the
// "never spend model quota" rule. A fetch spy proves it.
const fetchSpy = vi.fn(() => Promise.reject(new Error('no network in the mock path')))

beforeEach(() => {
  fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => vi.unstubAllGlobals())

describe('useOrgChat (no backend / !LIVE)', () => {
  it('runs in mock mode in tests', () => {
    expect(LIVE).toBe(false)
  })

  it('returns the org mock thread synchronously, ready, with no phase and no network', () => {
    const { result } = renderHook(() => useOrgChat())
    expect(result.current.status).toBe('ready')
    expect(result.current.phase).toBeNull()
    expect(result.current.canSend).toBe(true)
    expect(result.current.messages.length).toBeGreaterThan(0)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('appends the owner line locally with no POST', () => {
    const { result } = renderHook(() => useOrgChat())
    const before = result.current.messages.length
    act(() => {
      result.current.send('a local note')
    })
    expect(result.current.messages.map((m) => m.text)).toContain('a local note')
    expect(result.current.messages.at(-1)).toMatchObject({ role: 'user', text: 'a local note' })
    expect(result.current.messages).toHaveLength(before + 1)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('ignores an empty send', () => {
    const { result } = renderHook(() => useOrgChat())
    const before = result.current.messages.length
    act(() => {
      result.current.send('   ')
    })
    expect(result.current.messages).toHaveLength(before)
  })
})

describe('OrgChat component (no backend / !LIVE)', () => {
  it('renders the ongoing conversation and a working composer, opening no network', () => {
    render(<OrgChat />)
    // the mock conversation is shown
    expect(screen.getByLabelText('Conversation with Sutra')).toBeInTheDocument()
    expect(screen.getByText(/chat agent for the whole company/i)).toBeInTheDocument()

    const input = screen.getByRole('textbox', { name: /message sutra/i })
    const send = screen.getByRole('button', { name: 'Send' })
    expect(send).toBeDisabled() // empty composer

    fireEvent.change(input, { target: { value: 'ship the landing page' } })
    expect(send).not.toBeDisabled()
    fireEvent.submit(input.closest('form')!)

    expect(screen.getByText('ship the landing page')).toBeInTheDocument()
    expect((input as HTMLInputElement).value).toBe('') // cleared after send
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
