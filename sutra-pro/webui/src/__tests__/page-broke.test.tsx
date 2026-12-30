/** A page that breaks does not take the app along, and says it in words a person can use. */
import { fireEvent, render, screen } from '@testing-library/react'
import { RouteErrorBoundary } from '../components/RouteErrorBoundary'

it('says that the page could not be shown, with a way on; the words of the program stand folded under it', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  let broken = true
  function Page(): JSX.Element {
    if (broken) throw new TypeError('x is not a function')
    return <p>Here again</p>
  }
  render(
    <RouteErrorBoundary>
      <Page />
    </RouteErrorBoundary>,
  )
  expect(screen.getByRole('alert')).toHaveTextContent('This page could not be shown')
  expect(screen.queryByText(/x is not a function/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'What the program said' }))
  expect(screen.getByText('TypeError: x is not a function')).toBeInTheDocument()
  broken = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(screen.getByText('Here again')).toBeInTheDocument()
  quiet.mockRestore()
})

it('a page whose own file did not arrive has only the way that works: the browser would give the same answer to a second try', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const Page = (): JSX.Element => {
    throw new TypeError('Failed to fetch dynamically imported module: http://localhost/webui/assets/AttentionScreen-1.js')
  }
  render(
    <RouteErrorBoundary>
      <Page />
    </RouteErrorBoundary>,
  )
  expect(screen.getByRole('alert')).toHaveTextContent('Its file did not arrive. Nothing of your work is lost.')
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Load the app again' })).toBeInTheDocument()
  quiet.mockRestore()
})
