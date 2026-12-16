/** D698: while the team's run works, the team chat's box writes to the run (POST /api/chats/{sid}/messages), where Asha (Identity) answers
 *  at once and every agent reads it from its next step: no "Ask the model / Tell the team" choice then. */
import { fireEvent, render, screen } from '@testing-library/react'
import { Composer } from '../components/chat/Composer'

const memory = new Map<string, string>()
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v), removeItem: (k: string) => memory.delete(k), key: () => null, length: 0, clear: () => memory.clear() },
})

function box(teamWorking: boolean) {
  const onAskModel = vi.fn()
  const onSendTeam = vi.fn()
  render(
    <Composer sid="cs_team" who="Asha" canSend canAskModel isAgentChat={false} teamWorking={teamWorking} replying={false}
      onSendTeam={onSendTeam} onAskModel={onAskModel} onSteer={vi.fn()} onStop={vi.fn()} />,
  )
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'how far is it?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  return { onAskModel, onSendTeam }
}

it('while the team works, the message goes to the team run and there is no mode choice', () => {
  const { onAskModel, onSendTeam } = box(true)
  expect(screen.queryByRole('group', { name: 'Where this message goes' })).toBeNull()
  expect(onSendTeam).toHaveBeenCalledWith('how far is it?')
  expect(onAskModel).not.toHaveBeenCalled()
})

it('when the team is not working, the mode choice is back', () => {
  box(false)
  expect(screen.getByRole('group', { name: 'Where this message goes' })).toBeInTheDocument()
})
