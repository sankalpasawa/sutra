import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { ProjectScreen } from '../screens/ProjectScreen'
import { routeFetch, type Harness } from '../test/liveHarness'

// the header's attention badge reads GET /api/needs-you (the one read this page makes here), answered by exact URL
let net: Harness
beforeEach(() => {
  net = routeFetch({ 'GET /api/needs-you': [] })
})
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

function renderProject(id = 'gmail-slack') {
  return render(
    <MemoryRouter initialEntries={[`/project/${id}`]}>
      <Routes>
        <Route path="/project/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ProjectScreen chat', () => {
  it('appends the owner message when the composer is submitted, then clears it', () => {
    renderProject()
    const input = screen.getByRole('textbox', { name: /message identity/i }) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'What is the status?' } })
    fireEvent.submit(input.closest('form') as HTMLFormElement)
    expect(screen.getByText('What is the status?')).toBeInTheDocument()
    expect(input.value).toBe('')
  })

  it('closes and reopens the chat column', () => {
    renderProject()
    expect(screen.getByLabelText(/chat with identity/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close chat' }))
    expect(screen.queryByLabelText(/chat with identity/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /chat with identity/i }))
    expect(screen.getByLabelText(/chat with identity/i)).toBeInTheDocument()
  })
})
