import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { userWire, wire } from '../test/fixtures/chatWire'
import { startReads } from '../test/startKit'

// the served app: `fetch` is answered by exact `METHOD /path?query` keys, and a URL outside the table fails the test (afterEach)
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

let net: Harness

async function mount(extra: RouteTable = {}): Promise<void> {
  net = routeFetch(startReads(extra))
  render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
  // the output pick has read its types: the composer is complete
  await screen.findByRole('option', { name: 'Website' })
}

afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

describe('StartScreen composer', () => {
  it('opens the scope menu with the owner’s sections and changes the scope, sending nothing', async () => {
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /all projects/i }))
    const menu = screen.getByRole('menu', { name: /where this project lives/i })
    fireEvent.click(await within(menu).findByRole('menuitemradio', { name: 'People & HR' }))
    // the chip now reflects the chosen scope and the menu has closed
    expect(screen.getByRole('button', { name: /people & hr/i })).toBeInTheDocument()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    // with no project picked the choice is held for the one picked next: no PUT /api/sections yet (that write is proved in start-scope-live)
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([])
    expect(net.calls().filter((c) => c.url === '/api/sections')).toHaveLength(1)
  })

  it('shows the org conversation the server holds, read from cs_org, and no made-up thread', async () => {
    await mount({
      'GET /api/chats/cs_org/messages?after=0&limit=200': {
        messages: [wire({ id: 1, text: 'Tell me what to plan, and I will hand it to the teams.' }), userWire({ id: 2, text: 'Plan the autumn newsletter' })],
        next_after: 2,
      },
    })
    expect(await screen.findByText('Tell me what to plan, and I will hand it to the teams.')).toBeInTheDocument()
    expect(screen.getByText('Plan the autumn newsletter')).toBeInTheDocument()
    const reads = net.calls().map((c) => `${c.method} ${c.url}`)
    expect(reads).toContain('GET /api/chats/cs_org')
    expect(reads).toContain('GET /api/chats/cs_org/messages?after=0&limit=200')
    // the old sample thread is gone, and the one-shot brief box stays its own control above the conversation
    expect(screen.queryByText('Where did the café website land?')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /describe what to make/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument()
  })

  it('disables submit until there is a brief', async () => {
    await mount()
    const send = screen.getByRole('button', { name: 'Start' })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: /describe what to make/i }), {
      target: { value: 'a café website' },
    })
    expect(send).not.toBeDisabled()
  })
})
