import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { RawChatScreen } from '../screens/RawChatScreen'

// LIVE is false here (dev boot), so the screen runs on the sample data in data/rawchatMock.ts.
describe('RawChatScreen (preview / mock mode)', () => {
  it('shows the team, run and search controls and the run is live', () => {
    render(<RawChatScreen />)
    expect(screen.getByRole('heading', { name: 'Raw AI chat' })).toBeInTheDocument()
    expect(screen.getByLabelText('Team')).toBeInTheDocument()
    expect(screen.getByLabelText('Run')).toBeInTheDocument()
    expect(screen.getByLabelText('Search prompts and replies')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('live')
  })

  it('lists the run’s AI calls, the writing agents on top', () => {
    render(<RawChatScreen />)
    const list = screen.getByRole('navigation', { name: 'AI calls' })
    // live agent rows ("writing now") and real call rows
    expect(within(list).getAllByText('writing now').length).toBeGreaterThan(0)
    expect(within(list).getAllByRole('button').length).toBeGreaterThan(1)
  })

  it('opens the picked call as a chat, with SYSTEM / PROMPT / RAW REPLY and a Copy button', () => {
    render(<RawChatScreen />)
    const list = screen.getByRole('navigation', { name: 'AI calls' })
    // the first real call row carries a "#<id>" number
    const row = within(list).getAllByText(/^#\d+$/)[0].closest('button') as HTMLButtonElement
    fireEvent.click(row)
    expect(screen.getByText('SYSTEM PROMPT')).toBeInTheDocument()
    expect(screen.getByText('PROMPT')).toBeInTheDocument()
    expect(screen.getByText('RAW REPLY')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Copy the/ }).length).toBeGreaterThan(0)
  })

  it('shows the live agent’s text so far when its row is picked', () => {
    render(<RawChatScreen />)
    const list = screen.getByRole('navigation', { name: 'AI calls' })
    fireEvent.click(within(list).getAllByText('writing now')[0].closest('button') as HTMLButtonElement)
    expect(screen.getByText('REPLY SO FAR')).toBeInTheDocument()
  })
})
