import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Waiting } from '../components/ui/States'
import { ReportsPage } from '../screens/reports/ReportsPage'
import { bootServed, routeFetch } from '../test/liveHarness'

/** A page that waits long says what it waits for, in the words that it is read out with (913). */
beforeEach(() => void vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))

it('shows only the shape of the list for ten seconds, and then what it waits for', () => {
  render(<Waiting label="Loading your work" />)
  pass(9_900)
  expect(screen.getByRole('status', { name: 'Loading your work' })).toHaveTextContent('')
  expect(screen.queryByText('Loading your work.')).toBeNull()
  pass(200)
  expect(screen.getByText('Loading your work.')).toBeInTheDocument()
})

it('Run reports says how many runs are read, and that it is slow only once', () => {
  const unboot = bootServed()
  const server = routeFetch({})
  vi.stubGlobal('fetch', () => new Promise(() => undefined)) // a server that is still reading
  render(
    <MemoryRouter>
      <ReportsPage />
    </MemoryRouter>,
  )
  pass(10_100)
  expect(screen.getByText('Reading up to 50 runs. This takes longer only the first time after the app was opened.')).toBeInTheDocument()
  vi.unstubAllGlobals()
  server.restore()
  unboot()
})
