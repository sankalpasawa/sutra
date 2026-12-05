import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { ProjectScreen } from '../screens/ProjectScreen'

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
  it('closes and reopens the chat column', () => {
    renderProject()
    expect(screen.getByLabelText(/chat with identity/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close chat' }))
    expect(screen.queryByLabelText(/chat with identity/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /chat with identity/i }))
    expect(screen.getByLabelText(/chat with identity/i)).toBeInTheDocument()
  })
})
