import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { AttentionScreen } from '../screens/AttentionScreen'

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="loc">{loc.pathname}</div>
}

describe('AttentionScreen', () => {
  it('renders the owner inbox grouped by project, with kind chips and action verbs', async () => {
    render(
      <MemoryRouter>
        <AttentionScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Attention', level: 1 })).toBeInTheDocument()
    // items arrive from the data source (mock under test), grouped by project
    expect(await screen.findByText('Q3 pricing website')).toBeInTheDocument()
    expect(screen.getByText('Gmail to Slack digest agent')).toBeInTheDocument()
    expect(screen.getByText('Approve $20 budget to fund all 11 workflows')).toBeInTheDocument()
    // kind chips + action verbs
    expect(screen.getByText('Approval')).toBeInTheDocument()
    expect(screen.getByText('Blocked')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Unblock' })).toBeInTheDocument()
  })

  it('opening an item navigates to its project', async () => {
    render(
      <MemoryRouter initialEntries={['/attention']}>
        <Routes>
          <Route path="/attention" element={<AttentionScreen />} />
          <Route path="/project/:id" element={<div>project</div>} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>,
    )
    const review = await screen.findByRole('button', { name: 'Review' })
    fireEvent.click(review)
    expect(screen.getByTestId('loc').textContent).toBe('/project/q3-pricing')
  })
})
