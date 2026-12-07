import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { lateEventLoop, slowRender } from '../test/asyncUtils'

/** The loaded-runner flake of CI run 47810703600 (settings-writes-live "saves a typed path ... the folder the server now holds"), made deterministic.
 *
 *  `Folder` is the shape of the Working folder group: it loads a value, shows it, and fills its field from it in an EFFECT. On a loaded runner the commit that
 *  shows the value is followed by a late turn of the event loop: Testing Library's `setTimeout(0)` (after `findBy*`) ran BEFORE React's scheduler ran the
 *  commit's effect, so the test typed into the field and the effect then put the loaded value back over it. `slowRender` makes the scheduler yield after the commit;
 *  `lateEventLoop` makes the timer run first. src/test/asyncUtils.ts (installed by src/test/setup.ts) lets the scheduler's turn through before an async util returns. */

function Folder() {
  const [stored, setStored] = useState('')
  const [value, setValue] = useState('')
  useEffect(() => {
    void Promise.resolve().then(() => setStored('~/Work/atlas')) // an answer that arrives after mount, outside act, in the default lane: what a fetch does
  }, [])
  useEffect(() => setValue(stored), [stored]) // the field shows what is stored after every read
  if (stored) slowRender(6)
  return (
    <>
      <p>{stored ? `In use: ${stored}` : 'Loading'}</p>
      <input aria-label="Folder" value={value} onChange={(e) => setValue(e.target.value)} />
    </>
  )
}

const field = (): HTMLInputElement => screen.getByLabelText('Folder') as HTMLInputElement

let restore = (): void => {}
beforeEach(() => {
  restore = lateEventLoop()
})
afterEach(() => restore())

describe('what a test sees when an async util returns', () => {
  it('findBy returns with the effects of its commit run: the field an effect fills is filled', async () => {
    for (let i = 0; i < 8; i++) {
      const view = render(<Folder />)
      await screen.findByText('In use: ~/Work/atlas')
      expect(field().value).toBe('~/Work/atlas')
      view.unmount()
    }
  })

  it('waitFor returns with them too', async () => {
    for (let i = 0; i < 8; i++) {
      const view = render(<Folder />)
      await waitFor(() => expect(screen.getByText('In use: ~/Work/atlas')).toBeInTheDocument())
      expect(field().value).toBe('~/Work/atlas')
      view.unmount()
    }
  })

  it('what a test types right after is kept: the effect that mirrors the loaded value does not run over it', async () => {
    render(<Folder />)
    await screen.findByText('In use: ~/Work/atlas')
    fireEvent.change(field(), { target: { value: '~/Work/ledger' } })
    await new Promise((done) => setTimeout(done, 30)) // a later turn of the loop, in which a late effect would put the loaded folder back
    expect(field().value).toBe('~/Work/ledger')
  })

  it('an async util that never finds its target still fails after its own timeout, with its own message (the flush adds no wait to a failure)', async () => {
    render(<Folder />)
    const began = Date.now()
    await expect(screen.findByText('In use: nowhere', undefined, { timeout: 150 })).rejects.toThrow(/Unable to find an element with the text: In use: nowhere/)
    expect(Date.now() - began).toBeLessThan(2000)
  })
})
