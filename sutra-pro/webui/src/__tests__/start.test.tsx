import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'

describe('StartScreen composer', () => {
  it('opens the scope menu and changes the scope', () => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /all projects/i }))
    const menu = screen.getByRole('menu', { name: /where this project lives/i })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'People & HR' }))
    // the chip now reflects the chosen scope and the menu has closed
    expect(screen.getByRole('button', { name: /people & hr/i })).toBeInTheDocument()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('disables submit until there is a brief', () => {
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    const send = screen.getByRole('button', { name: 'Start' })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), {
      target: { value: 'a café website' },
    })
    expect(send).not.toBeDisabled()
  })
})
