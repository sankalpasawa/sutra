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
