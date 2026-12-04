import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { primaryNav } from '../components/shell/nav'

// vite dev / tests (no backend): every screen reachable from the shell renders its own heading.
function at(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('App routes', () => {
  it.each([
    ['/work', 'Work'],
    ['/recipes', 'Recipes'],
    ['/logs', 'Logs & diagnostics'],
    ['/settings', 'Settings & logs'],
  ])('%s shows %s', (path, heading) => {
    at(path)
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
  })

  it('the sidebar links to Work and Recipes, and Settings links to the logs', () => {
    expect(primaryNav.map((n) => n.to)).toEqual(expect.arrayContaining(['/work', '/recipes']))
    at('/settings')
    fireEvent.click(screen.getByRole('link', { name: 'Logs & diagnostics' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Logs & diagnostics' })).toBeInTheDocument()
  })

  it('an unknown address goes to the start screen', () => {
    at('/nowhere')
    expect(screen.getByRole('heading', { name: 'What should we make next?' })).toBeInTheDocument()
  })
})
